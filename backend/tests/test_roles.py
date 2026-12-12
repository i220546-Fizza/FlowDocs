def test_employee_cannot_administer(owner):
    employee = owner.invite("Employee")
    assert employee.get("/users").status_code == 403
    assert employee.get("/audit-logs").status_code == 403
    profile = employee.get("/company").json()
    assert employee.put("/company", json=profile).status_code == 403
    body = {"email": "x@example.com", "role_id": owner.role_id("Employee")}
    assert employee.post("/invitations", json=body).status_code == 403


def test_manager_can_read_team_but_not_change_it(owner):
    manager = owner.invite("Manager")
    assert manager.get("/users").status_code == 200
    assert manager.get("/audit-logs").status_code == 200
    target = owner.user["id"]
    assert manager.patch(f"/users/{target}", json={"is_active": False}).status_code == 403


def test_custom_role_permissions_apply(owner):
    created = owner.post(
        "/roles", json={"name": "Office Lead", "permissions": ["users.view", "users.manage"]}
    )
    assert created.status_code == 201
    lead = owner.invite("Office Lead")
    assert lead.get("/users").status_code == 200
    # They may invite up to their own level, never above it.
    body = {"email": "new@example.com", "role_id": owner.role_id("Company Admin")}
    assert lead.post("/invitations", json=body).status_code == 403
    assert lead.patch(f"/users/{owner.user['id']}", json={"name": "Taken"}).status_code == 403

    update = owner.put(
        f"/roles/{created.json()['id']}",
        json={"name": "Office Lead", "permissions": ["users.view"]},
    )
    assert update.status_code == 200
    assert lead.patch(f"/users/{lead.user['id']}", json={"name": "Me"}).status_code == 403


def test_system_roles_are_protected(owner):
    admin, employee = owner.role_id("Company Admin"), owner.role_id("Employee")
    body = {"name": "Company Admin", "permissions": []}
    assert owner.put(f"/roles/{admin}", json=body).status_code == 409
    assert owner.delete(f"/roles/{employee}").status_code == 409
    rename = {"name": "Staff", "permissions": []}
    assert owner.put(f"/roles/{employee}", json=rename).status_code == 409
    configured = {"name": "Employee", "permissions": ["users.view"]}
    assert owner.put(f"/roles/{employee}", json=configured).status_code == 200


def test_unknown_permission_and_duplicate_name_are_refused(owner):
    bad = owner.post("/roles", json={"name": "Odd", "permissions": ["everything"]})
    assert bad.status_code == 422
    duplicate = owner.post("/roles", json={"name": "Manager", "permissions": []})
    assert duplicate.status_code == 409


def test_last_admin_cannot_be_removed(owner):
    me = owner.user["id"]
    assert owner.patch(f"/users/{me}", json={"is_active": False}).status_code == 409
    demote = {"role_ids": [owner.role_id("Employee")]}
    assert owner.patch(f"/users/{me}", json=demote).status_code == 409
    assert owner.get("/auth/me").json()["roles"][0]["name"] == "Company Admin"


def test_disabling_a_user_signs_them_out(owner):
    employee = owner.invite("Employee")
    response = owner.patch(f"/users/{employee.user['id']}", json={"is_active": False})
    assert response.status_code == 200
    assert employee.get("/auth/me").status_code == 401


def test_invitation_works_once_and_can_be_revoked(owner, client):
    role = owner.role_id("Employee")
    created = owner.post("/invitations", json={"email": "j@example.com", "role_id": role})
    assert created.status_code == 201
    assert [i["email"] for i in owner.get("/invitations").json()] == ["j@example.com"]
    assert owner.delete(f"/invitations/{created.json()['id']}").status_code == 204
    assert owner.get("/invitations").json() == []


def test_changes_are_audited(owner):
    profile = owner.get("/company").json() | {"city": "Lahore"}
    assert owner.put("/company", json=profile).status_code == 200
    actions = [a["action"] for a in owner.get("/audit-logs").json()]
    assert "company.updated" in actions and "company.created" in actions


def test_company_profile_is_validated(owner):
    profile = owner.get("/company").json()
    assert owner.put("/company", json=profile | {"currency": "rupees"}).status_code == 422
    assert owner.put("/company", json=profile | {"timezone": "Mars/Base"}).status_code == 422


def test_custom_role_can_be_deleted_once_unused(owner):
    role = owner.post("/roles", json={"name": "Temp", "permissions": ["users.view"]}).json()
    assert owner.delete(f"/roles/{role['id']}").status_code == 204
    assert "Temp" not in [r["name"] for r in owner.get("/roles").json()]
