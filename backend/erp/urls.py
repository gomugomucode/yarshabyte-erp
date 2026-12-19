import json
from functools import wraps

from django.core.exceptions import ObjectDoesNotExist, RequestDataTooBig
from django.db import IntegrityError, OperationalError
from django.http import JsonResponse
from django.middleware.csrf import get_token
from django.urls import path
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_GET, require_POST

from .access import identify, person, session_action, session_data
from .common import Problem, check
from .services import command, snapshot


def csrf_error(request, reason=""):
    return JsonResponse({"error": "Session expired. Refresh the workspace and retry."}, status=403)


def body(request):
    check(request.content_type == "application/json", "Use application/json.", 415)
    try:
        data = json.loads(request.body)
        check(isinstance(data, dict), "Expected a JSON object.")
        return data
    except (ValueError, RecursionError):
        raise Problem("Invalid JSON.") from None


def api(view):
    @never_cache
    @wraps(view)
    def wrapper(request, **kwargs):
        try:
            return JsonResponse(view(request, **kwargs))
        except Problem as error:
            return JsonResponse({"error": str(error)}, status=error.status)
        except ObjectDoesNotExist:
            return JsonResponse({"error": "Record not found."}, status=404)
        except IntegrityError:
            return JsonResponse(
                {"error": "Duplicate name, SKU, reference or conflicting document."}, status=409
            )
        except RequestDataTooBig:
            return JsonResponse({"error": "Request too large."}, status=413)
        except OperationalError:
            return JsonResponse(
                {"error": "Database unavailable. Refresh before retrying."}, status=503
            )

    return wrapper


def operator(request):
    user = identify(request)
    check(user, "Sign in to access the workspace.", 401)
    return user


@require_GET
@api
def session(request):
    return session_data(request)


@require_POST
@api
def manage_session(request, action):
    return session_action(request, action, body(request))


@require_GET
@api
def workspace(request):
    user = operator(request)
    return {**snapshot(), "csrf": get_token(request), "user": person(user)}


@require_POST
@api
def execute(request, action):
    user = operator(request)
    return command(action, body(request), user=user, key=request.headers.get("Idempotency-Key"))


urlpatterns = [
    path("api/session", session),
    path("api/session/<str:action>", manage_session),
    path("api/workspace", workspace),
    path("api/<path:action>", execute),
]
