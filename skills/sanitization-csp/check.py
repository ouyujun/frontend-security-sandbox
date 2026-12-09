#!/usr/bin/env python3
"""Verify comment previews and CSP using a browser against the local sandbox."""

import os
import sys

from playwright.sync_api import Error, expect, sync_playwright

BASE = "http://127.0.0.1:8080"
MARKUP = '<b data-sandbox-marker="comment">Sandbox & verification</b>'
ENCODED = (
    '&lt;b data-sandbox-marker=&quot;comment&quot;&gt;'
    'Sandbox &amp; verification&lt;/b&gt;'
)


def check() -> None:
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=os.getenv("PLAYWRIGHT_CHROMIUM_EXECUTABLE")
        )
        try:
            page = browser.new_page()
            page.route(
                "**/*",
                lambda route: route.continue_()
                if route.request.url.startswith(f"{BASE}/")
                else route.abort(),
            )
            home = page.goto(f"{BASE}/")
            if home is None or not home.ok:
                raise AssertionError("無法讀取沙盒首頁。")
            directives = {
                item.strip()
                for item in home.headers.get("content-security-policy", "").split(";")
            }
            expected = {"script-src 'self'", "object-src 'none'", "frame-ancestors 'none'"}
            if not expected.issubset(directives):
                raise AssertionError(f"缺少 CSP 指令 {expected - directives}")

            form = page.locator("#comment")
            output = page.locator("#comment-output")
            for mode, expected_text in (("secure", ENCODED), ("vulnerable", MARKUP)):
                form.locator("[name=mode]").select_option(mode)
                form.locator("[name=text]").fill(MARKUP)
                with page.expect_response(f"{BASE}/api/comment") as submitted:
                    form.get_by_role("button", name="送出留言").click()
                response = submitted.value
                if response.status != 200:
                    raise AssertionError(f"{mode} 留言回傳 HTTP {response.status}")
                expect(output).to_have_text(expected_text)
                expect(page.locator('[data-sandbox-marker="comment"]')).to_have_count(0)
        finally:
            browser.close()


if __name__ == "__main__":
    try:
        check()
    except (AssertionError, Error) as error:
        print(f"WARN · sanitization_csp · {error}", file=sys.stderr)
        sys.exit(1)
    print("PASS · sanitization_csp")
