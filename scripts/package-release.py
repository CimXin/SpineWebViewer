#!/usr/bin/env python3
"""把 dist/ 打成带顶层目录的发布压缩包。"""
import json
import stat
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"
VERSION = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]
NAME = f"SpineWebViewer-v{VERSION}"
OUT_DIR = ROOT / "release"
OUT = OUT_DIR / f"{NAME}.zip"

EXECUTABLE = {
    "Start-Mac.command",
    "Start-Linux.sh",
    "serve.py",
}


def main():
    if not (DIST / "index.html").is_file():
        raise SystemExit("dist/index.html 不存在，请先 npm run build")
    OUT_DIR.mkdir(exist_ok=True)
    if OUT.exists():
        OUT.unlink()

    with zipfile.ZipFile(OUT, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for path in sorted(DIST.rglob("*")):
            if not path.is_file():
                continue
            rel = path.relative_to(DIST).as_posix()
            arc = f"{NAME}/{rel}"
            info = zipfile.ZipInfo(arc)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.create_system = 3
            mode = 0o755 if path.name in EXECUTABLE else 0o644
            info.external_attr = (stat.S_IFREG | mode) << 16
            data = path.read_bytes()
            # Windows 检出可能转换为 CRLF，Unix 脚本的 shebang 和命令都需要 LF。
            if path.name in EXECUTABLE:
                data = data.replace(b"\r\n", b"\n")
            zf.writestr(info, data)
    print(OUT)
    print(f"{OUT.stat().st_size} bytes")


if __name__ == "__main__":
    main()
