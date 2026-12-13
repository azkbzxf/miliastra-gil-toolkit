# Miliastra `.gil` Toolkit

A DSH skill + zero-dependency Python toolkit for reading, inspecting, and safely modifying **Miliastra Wonderland (千星奇域) `.gil` level save files**.

`.gil` is a Protobuf container with a custom 20-byte header. The format has no official documentation; everything here is from byte-level reverse engineering. The toolkit lets you:

- Inspect a save: container header, top-level fields, embedded Lua script, node graphs.
- Extract or replace the embedded Lua script — **byte-for-byte safe** (everything except the script is copied verbatim).
- Dump node-graph coordinates.
- Hard-verify any binary edit: container validity, field sequence, and that only allowed fields changed.

## Install into DSH

Copy the whole directory into `~/.dsh/skills/qianxing-gil-io/`:

```
~/.dsh/skills/qianxing-gil-io/
├── SKILL.md
├── README.md
├── LICENSE
└── scripts/
    ├── gil.py
    └── verify_gil.py
```

DSH scans only the first level under `skills/`, so the directory name must be `qianxing-gil-io`. No lock file or symlink is needed. On Windows, use `python` (not `python3`, which can be a WindowsApps stub).

## Usage

```powershell
# Inspect
python scripts/gil.py info LEVEL.gil
python scripts/gil.py graphs LEVEL.gil --out reports
python scripts/gil.py script LEVEL.gil --out embedded.lua

# Replace the embedded script (safe)
Copy-Item LEVEL.gil BASE.gil
python scripts/gil.py setscript BASE.gil new.lua -o LEVEL.gil
python scripts/verify_gil.py BASE.gil LEVEL.gil
python scripts/gil.py script LEVEL.gil --out _check.lua   # hash must equal new.lua
```

`verify_gil.py` allows field 50 (script) by default; pass `--allow <n> ...` for other fields, e.g. `--allow 10` for node graphs.

## Golden rules

1. **Back up first.** Binary edits are irreversible.
2. **Change only the target field.** Everything else must be byte-identical to BASE.
3. **Always verify.** An unverified `.gil` is not a finished edit.
4. **Absolute-offset discipline.** When writing nested fixed32 coordinates, use the field's `absContentStart`, never `contentStart + start`.
5. **BASE must be the pre-edit copy of this same file**, not another project's snapshot.

## License

MIT — see [LICENSE](LICENSE).
