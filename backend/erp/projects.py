"""Customer projects and milestone tasks."""

from django.contrib.auth.models import User
from django.utils import timezone

from .common import check, day, event, number, project_for, text
from .models import Customer, Project, Task


def new_project(data):
    project = Project.objects.create(
        name=text(data.get("name"), label="Project name"),
        customer=Customer.objects.get(pk=number(data.get("customer"))),
        budget=number(data.get("budget", 0), 10**12, 0, "Budget"),
        due=day(data.get("due")),
    )
    return event("Created project", "project", project.pk)


def new_task(data):
    project = project_for(data)
    check(project, "Select a project.")
    assignee = None
    if data.get("assignee") is not None:
        assignee = User.objects.get(pk=number(data["assignee"]), is_active=True)
    Task.objects.create(
        project=project,
        title=text(data.get("title"), label="Task"),
        assignee=assignee,
        due=day(data.get("due")),
    )
    return event("Added task", "project", project.pk)


def set_task(pk, data):
    task = Task.objects.get(pk=pk)
    project_for({"project": task.project_id})
    status = data.get("status")
    check(status in ("To do", "In progress", "Done"), "Invalid task status.")
    task = Task.objects.select_for_update().get(pk=pk)
    check(task.status != status, "Task already has this status.", 409)
    task.status = status
    task.save(update_fields=["status"])
    return event(f"Task {pk} moved to {status}", "project", task.project_id)


def set_project(pk, action):
    project = Project.objects.select_for_update().get(pk=pk)
    if action == "complete":
        check(not project.completed, "Project is already complete.", 409)
        check(not project.task_set.exclude(status="Done").exists(), "Finish open tasks first.", 409)
        project.completed = timezone.now()
    else:
        check(project.completed, "This project is already open.", 409)
        project.completed = None
    project.save(update_fields=["completed"])
    return event("Completed project" if project.completed else "Reopened project", "project", pk)
