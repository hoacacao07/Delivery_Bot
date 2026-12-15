"""Project-authored browser startup; needs only ordinary Python.

References: https://docs.python.org/3/library/webbrowser.html
https://docs.python.org/3/library/urllib.request.html
Existing server, credits and robot command contract are unchanged.
"""
import json
from pathlib import Path
import threading
import time
import urllib.request
import webbrowser

ROOT = Path(__file__).resolve().parent


def is_our_website(url, robot_url):
    """Reuse a matching website without replacing unrelated local services."""
    try:
        with urllib.request.urlopen(url + '/api/session', timeout=3) as response:
            session = json.load(response)
        return (session.get('website_service') is True
                and session.get('robot_api_url') == robot_url
                and session.get('preview_mode') is False)
    except (OSError, ValueError):
        return False


def open_when_ready(url, robot_url):
    """Open the default browser after the website responds."""
    deadline = time.monotonic() + 20
    while time.monotonic() < deadline:
        if is_our_website(url, robot_url):
            webbrowser.open(url)
            return
        time.sleep(0.4)
    print('Open your browser at ' + url + ' once the server is ready.', flush=True)


if __name__ == '__main__':
    config = json.loads((ROOT / 'website.json').read_text(encoding='utf-8'))
    url = f"http://127.0.0.1:{config['website_port']}"
    robot_url = config['robot_api_url']
    if is_our_website(url, robot_url):
        print('Website already running: ' + url)
        webbrowser.open(url)
    else:
        print('Keep this window open while using the website.', flush=True)
        print('Close it, or press Ctrl+C here, to stop the website.', flush=True)
        threading.Thread(target=open_when_ready, args=(url, robot_url), daemon=True).start()
        # Start the independent website only; never start Webots or a robot.
        import server
        server.main()
