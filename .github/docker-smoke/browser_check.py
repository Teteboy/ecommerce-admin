"""Signs in to the containerised dashboard in Chromium and visits every page.

Fails on any Content-Security-Policy violation or console error, and when the live-update
connection (Socket.IO over WebSocket through Nginx) does not come up.
Usage: python3 browser_check.py <base-url> <email>   (password from ADMIN_PASSWORD)
"""
import os
import re
import sys

from playwright.sync_api import expect, sync_playwright

base, email = sys.argv[1], sys.argv[2]
password = os.environ["ADMIN_PASSWORD"]
pages = ["orders", "products", "products/create", "inventory", "customers", "analytics", "ai-integration", "users", "settings"]

with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={"width": 1440, "height": 900})
    problems = []
    page.on("console", lambda m: problems.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: problems.append(str(e)))
    page.add_init_script(
        "document.addEventListener('securitypolicyviolation', e => console.error('CSP violation: ' + e.violatedDirective + ' ' + e.blockedURI))"
    )

    page.goto(base + "/login")
    page.get_by_label("Email", exact=True).fill(email)
    page.locator("input[type=password]").fill(password)
    page.get_by_role("button", name="Sign in", exact=True).click()
    page.wait_for_url(re.compile(r"/$"))
    expect(page.locator(".skz-live--on")).to_be_visible(timeout=15000)
    print("ok   signed in; live updates connected")

    for path in pages:
        page.goto(f"{base}/{path}")
        page.wait_for_load_state("networkidle")
        expect(page.locator("h1").first).to_be_visible()
        print(f"ok   /{path}")

    browser.close()
    if problems:
        print("Browser problems:\n  " + "\n  ".join(problems), file=sys.stderr)
        sys.exit(1)
    print("ok   no console errors or CSP violations")
