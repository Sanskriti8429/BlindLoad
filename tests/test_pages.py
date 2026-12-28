"""Checks that every page only asks for files the app really serves."""
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app.server import PAGES, PROJECT  # noqa: E402


def test_every_file_exists():
    assert all((PROJECT / "web" / name).exists() for name, _ in PAGES.values())


def test_pages_only_use_served_addresses():
    for name, kind in set(PAGES.values()):
        if kind == "text/html":
            text = (PROJECT / "web" / name).read_text(encoding="utf-8")
            for address in re.findall(r'(?:src|href)="(/[^"?#]*)', text):
                assert address in PAGES, (name, address)
