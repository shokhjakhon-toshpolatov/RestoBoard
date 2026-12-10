"""Every dish photo belongs to exactly one dish: no copied files, no photo shared by two dishes, none left unused."""
import hashlib
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "sql"))
import seed  # noqa: E402

PHOTOS = seed.DISH_PHOTO_DIR


def _all_dishes() -> list[str]:
    return [d[0] for d in seed.DISHES] + [n for names in seed.EXTRA_DISHES.values() for n in names]


def test_no_two_photo_files_are_the_same_picture():
    seen: dict[str, str] = {}
    for f in sorted(PHOTOS.glob("*.jpg")):
        h = hashlib.sha256(f.read_bytes()).hexdigest()
        assert h not in seen, f"{f.name} is a copy of {seen[h]}"
        seen[h] = f.name


def test_each_dish_has_its_own_photo_and_every_photo_has_a_dish():
    names = _all_dishes()
    urls = [seed.image_for(n) for n in names]
    used = [u for u in urls if u]
    assert len(used) == len(set(used)), "two dishes point at the same photo"
    slugs = {seed.dish_slug(n) for n in names}
    orphans = sorted(f.stem for f in PHOTOS.glob("*.jpg") if f.stem not in slugs and not f.stem.startswith("venue"))   # venue*: cafe interior shots, not dishes
    assert not orphans, f"photos that no dish uses: {orphans}"


def test_every_photo_is_credited():
    credits = (PHOTOS / "CREDITS.md").read_text(encoding="utf-8")
    missing = [f.name for f in PHOTOS.glob("*.jpg") if f.name not in credits and not f.stem.startswith("venue")]
    assert not missing, f"add these to CREDITS.md: {missing}"
