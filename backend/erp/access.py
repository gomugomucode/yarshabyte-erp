"""Django session authentication, first-owner setup and role policy."""

import re
import secrets

from django.conf import settings
from django.contrib.auth import authenticate, login, logout, update_session_auth_hash
from django.contrib.auth.models import Group, User
from django.contrib.auth.password_validation import validate_password
from django.core.cache import cache
from django.core.exceptions import ValidationError
from django.db import transaction
from django.middleware.csrf import get_token

from .common import Problem, check, event, text
from .models import Company, Event

RIGHTS = {
    "Owner": ["operations", "finance", "admin"],
    "Operations": ["operations"],
    "Accountant": ["finance"],
    "Viewer": [],
}


def role_of(user):
    if user.is_superuser:
        return "Owner"
    roles = {group.name for group in user.groups.all()} & {"Operations", "Accountant"}
    return roles.pop() if len(roles) == 1 else "Viewer"


def identify(request):
    if request.user.is_authenticated and request.user.is_active:
        return request.user
    if settings.DEMO:
        return User.objects.get(username="demo.owner", is_active=True)
    return None


def person(user):
    role = role_of(user)
    return dict(
        id=user.pk,
        username=user.username,
        name=user.get_full_name() or user.username,
        role=role,
        rights=RIGHTS[role],
        active=user.is_active,
    )


def session_data(request):
    user = identify(request)
    first = not user and not User.objects.exists()
    return dict(
        user=person(user) if user else None,
        csrf=get_token(request),
        demo=settings.DEMO,
        setup=first,
        canSetup=bool(first and settings.SETUP_CODE),
    )


def username(data):
    name = text(data.get("username"), label="Username").lower()
    check(
        re.fullmatch(r"[a-z0-9][a-z0-9._-]{2,49}", name),
        "Use 3–50 letters, digits, dots, underscores or hyphens for the username.",
    )
    return name


def password(data):
    value = data.get("password")
    check(
        isinstance(value, str) and 0 < len(value) <= 256 and value.isprintable(),
        "Enter a password of at most 256 characters.",
    )
    return value


def set_password(user, data):
    value = password(data)
    try:
        validate_password(value, user)
    except ValidationError as error:
        raise Problem(" ".join(error.messages)) from None
    user.set_password(value)


def create_user(data, *, owner=False):
    user = User(
        username=username(data),
        first_name=text(data.get("name"), label="Display name"),
        is_superuser=owner,
        is_staff=owner,
    )
    set_password(user, data)
    user.save()
    if not owner:
        assign_role(user, data.get("role"))
    return user


def assign_role(user, role):
    check(role in ("Operations", "Accountant", "Viewer"), "Choose a team role.")
    group, _ = Group.objects.get_or_create(name=role)
    user.groups.set([group])


def edit_team(data, pk=None):
    check(not settings.DEMO, "Team changes are disabled in the sample workspace.", 403)
    if pk is None:
        member = create_user(data)
        return event("Added " + role_of(member), "member", member.pk)
    member = User.objects.select_for_update().get(pk=pk)
    check(not member.is_superuser, "Owner accounts are managed locally.", 403)
    if data.get("active") is False:
        member.is_active = False
        # Revoking credentials invalidates outstanding sessions even after reactivation.
        member.set_unusable_password()
        action = "Disabled team member"
    else:
        if not member.is_active or data.get("password"):
            set_password(member, data)
        member.is_active = True
        assign_role(member, data.get("role"))
        action = "Set team role to " + role_of(member)
    member.save()
    return event(action, "member", pk)


def count_attempt():
    # The packaged deployment has a single loopback server, so use a process-local bucket.
    key = "yb-login-attempts"
    cache.add(key, 0, timeout=60)
    check(cache.incr(key) <= 10, "Too many sign-in attempts. Wait a minute.", 429)


@transaction.atomic
def session_action(request, action, data):
    if action == "logout":
        logout(request)
    elif action == "demo" and settings.DEMO:
        role = data.get("role")
        check(isinstance(role, str) and role in RIGHTS, "Unknown demo role.")
        user = User.objects.get(username="demo." + role.lower(), is_active=True)
        login(request, user)
    elif action == "setup" and not settings.DEMO:
        count_attempt()
        supplied = data.get("code")
        check(
            settings.SETUP_CODE
            and isinstance(supplied, str)
            and secrets.compare_digest(
                supplied.strip().encode(errors="replace"), settings.SETUP_CODE.encode()
            ),
            "Use the setup code shown in the launcher.",
            403,
        )
        Company.objects.select_for_update().get(pk=1)
        check(not User.objects.exists(), "An owner already exists.", 409)
        user = create_user(data, owner=True)
        Event.objects.create(
            action="Set up workspace", subject="member", ref=user.pk, actor=user.username
        )
        login(request, user)
    elif action == "login" and not settings.DEMO:
        count_attempt()
        user = authenticate(
            request, username=text(data.get("username")).lower(), password=password(data)
        )
        check(user and user.is_active, "Check your username and password.", 401)
        login(request, user)
        cache.delete("yb-login-attempts")
    elif action == "password" and not settings.DEMO:
        user = identify(request)
        check(user, "Sign in first.", 401)
        current = data.get("current")
        check(
            isinstance(current, str) and current.isprintable() and user.check_password(current),
            "Current password is incorrect.",
            400,
        )
        set_password(user, data)
        user.save(update_fields=["password"])
        update_session_auth_hash(request, user)
        Event.objects.create(
            action="Changed password", subject="member", ref=user.pk, actor=user.username
        )
    else:
        raise Problem("Unknown session action.", 404)
    return session_data(request)
