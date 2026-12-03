#!/usr/bin/env python3
"""Inline every modes/*.js into shell.html -> zalipalka.html (single offline file)."""
import pathlib
root = pathlib.Path(__file__).parent
order = (root/'modes'/'ORDER').read_text().split() if (root/'modes'/'ORDER').exists() else []
files = [root/'modes'/f for f in order] or sorted((root/'modes').glob('*.js'))
parts = [f"<script>/* {f.name} */\n(function(){{\n{f.read_text()}\n}})();\n</script>" for f in files if f.exists()]
out = (root/'shell.html').read_text().replace('<!--MODES-->', '\n'.join(parts))
(root/'zalipalka.html').write_text(out)
print('built', len(parts), 'modes ->', root/'zalipalka.html', len(out)//1024, 'KB')
