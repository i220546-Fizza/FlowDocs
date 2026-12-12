from datetime import timedelta

from fastapi import HTTPException

from app.core import ratelimit
from app.core.config import get_settings
from app.modules.identity import service
from tests.conftest import PASSWORD, emailed_token

AUTH = "/api/v1/auth"


def login(http, email, password=PASSWORD, **extra):
    body = {"email": email, "password": password, "client": "mobile", **extra}
    return http.post(f"{AUTH}/login", json=body)


def test_register_creates_company_admin(owner):
    assert owner.user["company_name"] == "Acme Traders"
    assert [r["name"] for r in owner.user["roles"]] == ["Company Admin"]
    assert "users.manage" in owner.user["permissions"]
    assert owner.get("/auth/me").json()["email"] == owner.email


def test_duplicate_email_is_refused_case_insensitively(client, owner):
    body = {
        "company_name": "Other",
        "name": "X",
        "email": owner.email.upper(),
        "password": PASSWORD,
    }
    assert client.post(f"{AUTH}/register", json=body).status_code == 409


def test_short_password_is_refused_without_echoing_it(client):
    body = {"company_name": "A", "name": "B", "email": "a@example.com", "password": "secret123"}
    response = client.post(f"{AUTH}/register", json=body)
    assert response.status_code == 422
    assert "secret123" not in response.text


def test_wrong_password_and_unknown_email_look_the_same(client, owner):
    wrong = login(client, owner.email, "not-the-password")
    unknown = login(client, "nobody@example.com", "not-the-password")
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json() == unknown.json()


def test_account_locks_after_repeated_failures(client, owner):
    for _ in range(service.MAX_FAILED_LOGINS):
        login(client, owner.email, "not-the-password")
    assert login(client, owner.email).status_code == 401


def test_web_gets_refresh_cookie_not_token(client, owner):
    response = login(client, owner.email, client="web")
    assert response.json()["refresh_token"] is None
    cookie = response.headers["set-cookie"].lower()
    assert "httponly" in cookie and "path=/api/v1/auth" in cookie and "samesite=lax" in cookie

    # Without the custom header another website could trigger this, so it is refused.
    assert client.post(f"{AUTH}/refresh", json={}).status_code == 403
    ok = client.post(f"{AUTH}/refresh", json={}, headers={"X-FlowDocs-Client": "web"})
    assert ok.status_code == 200 and ok.json()["refresh_token"] is None


def test_refresh_rotates_and_reuse_ends_the_whole_sign_in(client, owner):
    first = owner.tokens["refresh_token"]
    second = client.post(f"{AUTH}/refresh", json={"refresh_token": first}).json()
    assert second["refresh_token"] != first

    assert client.post(f"{AUTH}/refresh", json={"refresh_token": first}).status_code == 401
    reused = client.post(f"{AUTH}/refresh", json={"refresh_token": second["refresh_token"]})
    assert reused.status_code == 401
    assert owner.get("/auth/me").status_code == 401


def test_logout_stops_the_access_token_at_once(client, owner):
    client.post(f"{AUTH}/logout", json={"refresh_token": owner.tokens["refresh_token"]})
    assert owner.get("/auth/me").status_code == 401


def test_sessions_can_be_listed_and_revoked(client, owner):
    phone = login(client, owner.email, device_name="Phone").json()
    sessions = owner.get("/auth/sessions").json()
    assert len(sessions) == 2
    other = next(s for s in sessions if not s["current"])
    assert other["device_name"] == "Phone"
    assert owner.delete(f"/auth/sessions/{other['id']}").status_code == 204
    headers = {"Authorization": f"Bearer {phone['access_token']}"}
    assert client.get(f"{AUTH}/me", headers=headers).status_code == 401


def test_password_reset_works_once_and_signs_out_everywhere(client, owner):
    assert client.post(f"{AUTH}/password/forgot", json={"email": owner.email}).status_code == 200
    token = emailed_token()
    body = {"token": token, "password": "a-brand-new-password"}
    assert client.post(f"{AUTH}/password/reset", json=body).status_code == 200
    assert client.post(f"{AUTH}/password/reset", json=body).status_code == 400
    assert owner.get("/auth/me").status_code == 401
    assert login(client, owner.email, "a-brand-new-password").status_code == 200


def test_forgot_password_does_not_reveal_accounts(client, owner):
    known = client.post(f"{AUTH}/password/forgot", json={"email": owner.email})
    unknown = client.post(f"{AUTH}/password/forgot", json={"email": "nobody@example.com"})
    assert known.json() == unknown.json()


def test_expired_reset_link_is_refused(client, owner, monkeypatch):
    client.post(f"{AUTH}/password/forgot", json={"email": owner.email})
    later = service.now() + timedelta(hours=2)
    monkeypatch.setattr(service, "now", lambda: later)
    body = {"token": emailed_token(), "password": "a-brand-new-password"}
    assert client.post(f"{AUTH}/password/reset", json=body).status_code == 400


def test_forged_and_missing_tokens_are_refused(client):
    assert client.get(f"{AUTH}/me").status_code == 401
    headers = {"Authorization": "Bearer not-a-token"}
    assert client.get(f"{AUTH}/me", headers=headers).status_code == 401


def test_rate_limit_uses_redis(monkeypatch):
    monkeypatch.setattr(get_settings(), "rate_limit_enabled", True)
    key = f"test:{service.uuid.uuid4()}"
    ratelimit.check(key, 2, 60)
    ratelimit.check(key, 2, 60)
    try:
        ratelimit.check(key, 2, 60)
    except HTTPException as error:
        assert error.status_code == 429
    else:
        raise AssertionError("third attempt was not limited")
