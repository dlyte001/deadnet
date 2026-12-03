#!/usr/bin/env python3
"""Heuristic release audit. Never prints matching secret values or live data."""
import io
import json
from pathlib import Path
import re
import subprocess
import tarfile


def git(*args):
    return subprocess.check_output(['git', *args])


rules = {
    'private-key': rb'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----',
    'github-token': rb'(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})',
    'aws-access-id': rb'(?<![A-Z0-9])AKIA[A-Z0-9]{16}(?![A-Z0-9])',
    'slack-token': rb'xox[baprs]-[A-Za-z0-9-]{25,}',
    'literal-device-token': rb'(?i)["\']?token["\']?\s*[:=]\s*["\']([a-f0-9]{64})["\']',
    'literal-registration-secret': rb'(?i)REGISTRATION_CODE["\']?\s*[:=]\s*["\']?([a-f0-9]{32,})(?![a-f0-9])',
}
findings = []
counts = {'workingFiles': 0, 'historicalTextBlobs': 0, 'archiveMembers': 0}


def scan(label, data):
    if b'\x00' in data or len(data) > 4_000_000:
        return
    for name, pattern in rules.items():
        for match in re.finditer(pattern, data):
            if name == 'literal-device-token' and len(set(match.group(1))) <= 2:
                continue  # Deterministic test fixtures, not live identities.
            findings.append({'file': label, 'rule': name})
            break


paths = git('ls-files', '-z', '--cached', '--others', '--exclude-standard').decode().split('\0')
for name in filter(None, paths):
    path = Path(name)
    if not path.is_file():
        continue
    counts['workingFiles'] += 1
    if re.search(r'(?:^|/)\.env(?:$|\.(?!example$))|(?:^|/)\.aws/credentials$|\.(?:sqlite(?:3)?|db)(?:-(?:wal|shm|journal))?$|\.(?:pem|key)$', name):
        findings.append({'file': name, 'rule': 'sensitive-filename'})
    data = path.read_bytes()
    if name.endswith('.tar.gz'):
        with tarfile.open(fileobj=io.BytesIO(data), mode='r:gz') as archive:
            for member in archive.getmembers():
                if member.isfile():
                    counts['archiveMembers'] += 1
                    if re.search(r'(?:^|/)\.env(?:$|\.(?!example$))|(?:^|/)\.aws/credentials$|\.(?:sqlite(?:3)?|db|pem|key)$', member.name):
                        findings.append({'file': f'{name}!{member.name}', 'rule': 'sensitive-archive-filename'})
                    scan(f'{name}!{member.name}', archive.extractfile(member).read())
    else:
        scan(name, data)

# Inspect reachable history without checkout, extraction or rewriting.
objects = git('rev-list', '--objects', '--all').decode().splitlines()
for entry in objects:
    oid, _, name = entry.partition(' ')
    if not name or git('cat-file', '-t', oid).strip() != b'blob':
        continue
    data = git('cat-file', 'blob', oid)
    if b'\x00' not in data and len(data) <= 4_000_000:
        counts['historicalTextBlobs'] += 1
        scan(f'history:{oid[:12]}:{name}', data)
    if re.search(r'(?:^|/)\.env(?:$|\.(?!example$))|(?:^|/)\.aws/credentials$|\.(?:sqlite(?:3)?|db)(?:-(?:wal|shm|journal))?$|\.(?:pem|key)$', name):
        findings.append({'file': f'history:{oid[:12]}:{name}', 'rule': 'sensitive-filename'})

for remote in git('remote').decode().splitlines():
    url = git('remote', 'get-url', remote).decode().strip()
    if re.search(r'https?://[^/]+@', url):
        findings.append({'file': f'git-remote:{remote}', 'rule': 'embedded-remote-credential'})

required = ['LICENSE', 'package-lock.json', '.kiro/specs/deadnet/requirements.md', '.kiro/specs/deadnet/design.md', '.kiro/specs/deadnet/tasks.md', '.kiro/hooks/test-on-save.json']
for name in required:
    if not git('ls-files', '--', name).strip():
        findings.append({'file': name, 'rule': 'required-file-not-tracked'})
print(json.dumps({'scope': counts, 'findings': findings, 'result': 'PASS' if not findings else 'REVIEW REQUIRED', 'limitations': 'Heuristic text/archive/history scan; no OCR, remote secret validation or guarantee. Owner must approve metadata and screenshots.'}, indent=2))
raise SystemExit(1 if findings else 0)
