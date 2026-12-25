import os, zipfile

ROOT = '/workspace/samra'
OUT = '/downloads/samra-project.zip'
SKIP_DIRS = {'node_modules', '.git', 'uploads', 'tmp', '.cache'}
SKIP_FILES = {'.DS_Store'}

count = 0
with zipfile.ZipFile(OUT, 'w', zipfile.ZIP_DEFLATED) as z:
    for base, dirs, files in os.walk(ROOT):
        dirs[:] = [d for d in dirs if d not in SKIP_DIRS]
        rel_base = os.path.relpath(base, ROOT)
        if rel_base == 'data':
            # only the seed database ships; runtime databases stay out
            files = [f for f in files if f == 'seed']
            dirs[:] = [d for d in dirs if d == 'seed']
            continue
        for f in files:
            if f in SKIP_FILES or f.endswith('.db-wal') or f.endswith('.db-shm'):
                continue
            p = os.path.join(base, f)
            if os.path.getsize(p) > 8 * 1024 * 1024:
                continue
            arc = os.path.relpath(p, ROOT)
            z.write(p, arc)
            count += 1
print('files:', count, 'size KB:', round(os.path.getsize(OUT) / 1024))
