"""Integration checks for an EXPLICIT DISPOSABLE branch. Persists synthetic documents there."""
import os
import sys
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from time import monotonic
from urllib.parse import urlparse
from uuid import uuid4

import django


def require_disposable():
    endpoint = os.getenv("YB_VERIFY_BRANCH","")
    host = urlparse(os.getenv("DATABASE_URL","")).hostname or ""
    if (not endpoint.startswith("ep-") or not host.startswith(endpoint+"-pooler.") or
        os.getenv("YB_DEMO") == "1" or "--disposable" not in sys.argv):
        sys.exit("Set the disposable endpoint ID, its pooled URL and pass --disposable.")


def run():
    from django.db import connections
    from django.contrib.auth.models import User
    from erp.services import command, snapshot, Problem

    def race(actions):
        barrier=Barrier(len(actions),timeout=30)
        def run_command(args):
            try:
                connections["default"].ensure_connection()
                barrier.wait()
                return command(*args[:2],**(args[2] if len(args)>2 else {}))
            except Problem as error:
                return error.status
            finally:
                connections.close_all()
        with ThreadPoolExecutor(max_workers=len(actions)) as pool:
            return list(pool.map(run_command,actions))

    ref=uuid4().hex[:12]
    buyer=command("customers",{"name":"Example "+ref})["id"]
    item=command("items",{"sku":ref,"name":"Concurrency check","price":1000,"opening":5,"cost":245})["id"]
    orders=[command("orders",{"customer":buyer,"lines":[{"item":item,"qty":4}]})["id"] for _ in range(2)]
    result=race([(f"orders/{o}/confirm",{}) for o in orders])
    assert result.count(409)==1, result
    sale=next(row["id"] for row in result if isinstance(row,dict))
    command(f"orders/{sale}/ship",{})
    command("invoices",{"sale":sale})
    result=race([("payments",{"sale":sale,"amount":3000,"reference":ref+suffix}) for suffix in ("A","B")])
    assert result.count(409)==1, result
    owner=User.objects.create_user("test-"+ref,password=None,is_superuser=True)
    key=str(uuid4())
    action=("receipts",{"item":item,"qty":1,"cost":10},{"user":owner,"key":key})
    result=race([action,action])
    assert result[0]==result[1] and isinstance(result[0],dict),result
    start=monotonic()
    data=snapshot()
    assert next(i["available"] for i in data["items"] if i["id"]==item)==2
    assert next(i["due"] for i in data["invoices"] if i["sale"]==sale)==1000
    assert not any(data["differences"].values()),data["differences"]
    print("Concurrent reservations, payments, retries and reconciliation passed.")
    print(f"Snapshot took {monotonic()-start:.2f} seconds.")
    assert data==snapshot(pipeline=False),"Pipeline differs from standard Django queries"
    print("Both read paths agree.")
    connections.close_all()


if __name__=="__main__":
    require_disposable()
    os.environ["DJANGO_SETTINGS_MODULE"]="erp.settings"
    django.setup()
    run()
