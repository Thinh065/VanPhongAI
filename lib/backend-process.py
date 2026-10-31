"""Fixed local backend smoke check. Input and progress use a private parent pipe."""
import hashlib
import json
import os
from pathlib import Path
import runpy
import socket
import sys
import threading
import time
import urllib.request

PROTOCOL = os.dup(1)
# Suppress both Python and native dependency output; configuration never enters logs.
_sink = open(os.devnull, 'w')
os.dup2(_sink.fileno(), 1)
os.dup2(_sink.fileno(), 2)


def emit(value):
    try:
        os.write(PROTOCOL, (json.dumps(value, ensure_ascii=True) + '\n').encode('ascii'))
    except OSError:
        os._exit(3)


class CheckError(PermissionError):
    pass


class Cancelled(Exception):
    pass


def main():
    initial = sys.stdin.readline(32769)
    if len(initial) > 32768 or not initial.endswith('\n'):
        return 2
    request = json.loads(initial)
    folder = Path(request['folder']).resolve(strict=True)
    entries = request['files']
    if not isinstance(entries, list) or not 1 <= len(entries) <= 110:
        return 2
    expected = {}
    for item in entries:
        relative = item['path']
        p = Path(relative)
        if p.is_absolute() or '..' in p.parts or '\\' in relative or not (
                relative.startswith('app/') and relative.endswith('.py') or
                relative in ('requirements.txt', 'requirements-lock.txt', '.venv/pyvenv.cfg', '.env')):
            return 2
        expected[relative] = item['stamp'].split(':')[0] if item['stamp'] else None
    stop = threading.Event()
    holder = []

    def watch_parent():
        while True:
            line = sys.stdin.readline()
            if not line:
                # No child processes are used. Exit closes every socket, even during a stuck import.
                os._exit(3)
            if line.strip() == 'stop':
                stop.set()
                if holder:
                    holder[0].should_exit = True

    threading.Thread(target=watch_parent, daemon=True).start()
    result = {'status': 'blocked', 'runtime': [], 'lockDifferenceCount': 0,
              'pipCheck': 'unknown', 'configuration': None, 'health': None,
              'stopped': False, 'sourceUnchanged': False, 'externalRequests': 0}
    denied = []

    def inside(value):
        if not isinstance(value, (str, bytes, os.PathLike)):
            return False
        try:
            target = Path(os.fsdecode(value)).resolve()
            return target == folder or folder in target.parents
        except (OSError, ValueError):
            return True

    def audit(event, args):
        if event in ('socket.connect', 'socket.bind', 'socket.sendto'):
            target = args[-1]
            if not isinstance(target, tuple) or target[0] not in ('127.0.0.1', '::1'):
                result['externalRequests'] += 1
                raise CheckError('external_blocked')
        if event == 'socket.getaddrinfo' and args[0] not in ('127.0.0.1', '::1', 'localhost'):
            result['externalRequests'] += 1
            raise CheckError('external_blocked')
        if event in ('subprocess.Popen', 'os.system', 'os.exec', 'os.posix_spawn', 'os.spawn'):
            # Python 3.10 platform probes catch OSError and use native Windows APIs.
            # A handled denial is safe: no process was created. Unhandled denial still fails.
            raise CheckError('external_blocked')
        if event == 'open' and inside(args[0]):
            flags = args[2] if len(args) > 2 and isinstance(args[2], int) else 0
            if flags & (os.O_WRONLY | os.O_RDWR | os.O_CREAT | os.O_TRUNC | os.O_APPEND):
                denied.append(event)
                raise CheckError('external_blocked')
        if event in ('os.remove', 'os.rmdir', 'os.mkdir', 'os.rename', 'os.link', 'os.symlink', 'os.truncate', 'os.chmod', 'os.utime'):
            if any(inside(value) for value in args[:2]):
                denied.append(event)
                raise CheckError('external_blocked')

    sys.addaudithook(audit)

    def snapshot():
        found = {}
        actual_sources = {str(p.relative_to(folder)).replace('\\', '/') for p in (folder / 'app').rglob('*.py') if '__pycache__' not in p.parts}
        if actual_sources != {name for name in expected if name.startswith('app/')}:
            raise CheckError('source_changed')
        for name in expected:
            item = folder / name
            if item.is_symlink() or (item.exists() and item.stat().st_nlink != 1):
                raise CheckError('source_changed')
            found[name] = hashlib.sha256(item.read_bytes()).hexdigest() if item.exists() else None
        return found

    def phase(name):
        if stop.is_set():
            raise Cancelled()
        emit({'event': 'phase', 'phase': name})

    server = None
    thread = None
    listener = None
    try:
        phase('preflight')
        if snapshot() != expected:
            raise CheckError('source_changed')
        # -S skips .pth and sitecustomize. Load only the selected existing environment's packages.
        sys.path.insert(0, str(folder / '.venv/Lib/site-packages'))
        phase('packages')
        import importlib.metadata as metadata
        from packaging.requirements import Requirement
        names = {'fastapi', 'uvicorn', 'httpx', 'pydantic-settings', 'PyJWT'}
        for line in (folder / 'requirements.txt').read_text(encoding='utf-8').splitlines():
            if not line.strip() or line.lstrip().startswith('#'):
                continue
            req = Requirement(line)
            if req.name not in names or (req.marker and not req.marker.evaluate()):
                raise CheckError('dependency_missing')
            try:
                version = metadata.version(req.name)
                ok = req.specifier.contains(version)
            except metadata.PackageNotFoundError:
                version, ok = None, False
            result['runtime'].append({'name': req.name, 'version': version, 'compatible': ok})
        if len(result['runtime']) != 5 or {r['name'] for r in result['runtime']} != names or not all(r['compatible'] for r in result['runtime']):
            raise CheckError('dependency_missing')
        for line in (folder / 'requirements-lock.txt').read_text(encoding='utf-8').splitlines():
            if not line.strip() or line.lstrip().startswith('#'):
                continue
            req = Requirement(line)
            try:
                ok = req.specifier.contains(metadata.version(req.name))
            except metadata.PackageNotFoundError:
                ok = False
            result['lockDifferenceCount'] += int(not ok)
        sys.argv = ['pip', '--isolated', '--disable-pip-version-check', 'check']
        try:
            runpy.run_module('pip', run_name='__main__')
            pip_code = 0
        except SystemExit as error:
            pip_code = error.code
        result['pipCheck'] = 'passed' if pip_code == 0 else 'failed'
        if pip_code != 0:
            raise CheckError('dependency_conflict')
        phase('configuration')
        if snapshot() != expected:
            raise CheckError('source_changed')
        sys.path.insert(0, str(folder))
        from app.config import Settings
        try:
            settings = Settings()
        except Exception:
            raise CheckError('config_invalid') from None
        result['configuration'] = {'valid': True, 'supabaseConfigured': settings.configured,
                                   'goongConfigured': bool(settings.goong_api_key.get_secret_value())}
        if not settings.configured:
            raise CheckError('config_missing')
        phase('starting')
        import uvicorn
        from app.main import app
        listener = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        listener.bind(('127.0.0.1', 0))
        listener.listen(16)
        port = listener.getsockname()[1]
        server = uvicorn.Server(uvicorn.Config(app, host='127.0.0.1', port=port, workers=1,
                                log_level='critical', access_log=False, lifespan='on'))
        holder.append(server)
        thread = threading.Thread(target=lambda: server.run(sockets=[listener]), daemon=True)
        thread.start()
        deadline = time.monotonic() + 15
        while not server.started and thread.is_alive() and time.monotonic() < deadline:
            if stop.wait(0.05):
                raise Cancelled()
        if not server.started:
            raise CheckError('startup_failed')
        phase('health')
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        try:
            with opener.open(f'http://127.0.0.1:{port}/health', timeout=3) as response:
                content = response.read(4097)
                if len(content) > 4096:
                    raise CheckError('health_failed')
                body = json.loads(content)
                result['health'] = {'httpStatus': response.status,
                                    'status': 'ok' if body.get('status') == 'ok' else 'unknown',
                                    'supabaseConfigured': body.get('supabase_configured') is True}
        except Exception:
            raise CheckError('health_failed') from None
        if result['health'] != {'httpStatus': 200, 'status': 'ok', 'supabaseConfigured': True}:
            raise CheckError('health_failed')
        result['status'] = 'passed'
    except Cancelled:
        result['status'] = 'failed'
        result['errorCode'] = 'internal_error'
    except CheckError as error:
        result['errorCode'] = str(error)
        result['status'] = 'blocked' if str(error) in ('dependency_missing', 'dependency_conflict', 'config_missing', 'config_invalid', 'source_changed') else 'failed'
    except BaseException:
        result['status'] = 'failed'
        result['errorCode'] = 'internal_error'
    finally:
        emit({'event': 'phase', 'phase': 'stopping'})
        if server is not None:
            server.should_exit = True
        if thread is not None:
            thread.join(timeout=4)
        if listener is not None:
            listener.close()
        result['stopped'] = thread is None or not thread.is_alive()
        try:
            result['sourceUnchanged'] = snapshot() == expected
        except BaseException:
            result['sourceUnchanged'] = False
        if not result['sourceUnchanged']:
            result['status'], result['errorCode'] = 'failed', 'source_changed'
        elif result['externalRequests'] or denied:
            result['status'], result['errorCode'] = 'failed', 'external_blocked'
        elif not result['stopped']:
            result['status'], result['errorCode'] = 'failed', 'startup_failed'
        emit({'event': 'result', 'result': result})
    return 0


if __name__ == '__main__':
    try:
        exit_code = main()
    except BaseException:
        exit_code = 2
    sys.exit(exit_code)