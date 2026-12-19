"""Loopback application settings. Only isolated demos and tests use SQLite."""

import os
import secrets
import sys
from pathlib import Path

import dj_database_url
from django.core.exceptions import ImproperlyConfigured
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[1]
load_dotenv(ROOT / ".env")
TESTING = sys.argv[1:2] == ["test"]
DEMO = not TESTING and os.getenv("YB_DEMO") == "1"
SECRET_KEY = os.environ.get("DJANGO_SECRET_KEY")
if DEMO or TESTING:
    SECRET_KEY = os.getenv("YB_DEMO_SECRET") or secrets.token_urlsafe(64)
elif not SECRET_KEY:
    raise ImproperlyConfigured("Set DJANGO_SECRET_KEY in backend/.env.")
SETUP_CODE = os.getenv("YB_SETUP_CODE", "")
ALLOWED_HOSTS = ["127.0.0.1", "localhost"]
INSTALLED_APPS = [
    "django.contrib.contenttypes",
    "django.contrib.auth",
    "django.contrib.sessions",
    "erp",
]
ROOT_URLCONF = "erp.urls"
MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]
AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {
        "NAME": "django.contrib.auth.password_validation.MinimumLengthValidator",
        "OPTIONS": {"min_length": 12},
    },
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]
SESSION_COOKIE_AGE = 8 * 60 * 60
SESSION_COOKIE_SAMESITE = "Strict"
SESSION_COOKIE_NAME = "yb_demo_session" if DEMO else "yb_session"
CSRF_COOKIE_NAME = "yb_demo_csrf" if DEMO else "yb_csrf"
CSRF_COOKIE_SAMESITE = "Strict"
CSRF_TRUSTED_ORIGINS = ["http://127.0.0.1:4310", "http://localhost:4310"]
if os.getenv("YB_BROWSER_TEST")=="1":
    CSRF_TRUSTED_ORIGINS=["http://127.0.0.1:4312"]
    CSRF_COOKIE_NAME="yb_test_csrf"
    SESSION_COOKIE_NAME="yb_test_session"
CSRF_FAILURE_VIEW = "erp.urls.csrf_error"
USE_TZ = True
TIME_ZONE = "Asia/Kathmandu"
DATA_UPLOAD_MAX_MEMORY_SIZE = 32768
if TESTING or DEMO:
    db = {
        "ENGINE": "django.db.backends.sqlite3",
        "NAME": os.getenv("YB_DEMO_FILE") or ROOT / "demo-v4.sqlite3",
        "OPTIONS": {"transaction_mode": "IMMEDIATE"},
    }
else:
    url = os.getenv("DATABASE_URL")
    if sys.argv[1:2] in (["migrate"], ["makemigrations"], ["showmigrations"]):
        url = os.getenv("DIRECT_DATABASE_URL") or url
    if not url or not url.startswith(("postgres://", "postgresql://")):
        raise ImproperlyConfigured("Set DATABASE_URL in backend/.env to your Neon Postgres URL.")
    db = dj_database_url.parse(url, conn_max_age=60, conn_health_checks=True)
    db["DISABLE_SERVER_SIDE_CURSORS"] = True
    db.setdefault("OPTIONS", {}).update(
        sslmode="require", prepare_threshold=None, connect_timeout=12
    )
DATABASES = {"default": db}
