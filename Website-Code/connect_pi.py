"""Keep the two SSH forwards open. This helper cannot dispatch or start the robot.
OpenSSH options https://man.openbsd.org/ssh_config
"""
import argparse
import re
import subprocess
import time


def tunnel(destination):
    # Accept a login name and a private hostname or IPv4 address, never SSH options.
    if not re.fullmatch(r"[a-zA-Z0-9_][a-zA-Z0-9_.-]*@[a-zA-Z0-9][a-zA-Z0-9.-]*", destination):
        raise ValueError("Enter the Pi login and address as username@host")
    return ["ssh", "-N", "-T", "-o", "ExitOnForwardFailure=yes",
            "-o", "ServerAliveInterval=3", "-o", "ServerAliveCountMax=3",
            "-o", "ConnectTimeout=8", "-o", "BatchMode=yes",
            "-o", "StrictHostKeyChecking=yes",
            "-L", "127.0.0.1:8891:127.0.0.1:8891",
            "-L", "127.0.0.1:8879:127.0.0.1:8879", destination]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("destination", help="username@private-hostname")
    args = parser.parse_args()
    try:
        command = tunnel(args.destination)
        while True:
            print("Connecting the dashboard. Press Ctrl+C to stop.", flush=True)
            started = time.monotonic()
            with subprocess.Popen(command) as child:
                try:
                    child.wait()
                except KeyboardInterrupt:
                    child.terminate()
                    raise
            if time.monotonic() - started < 3:
                raise SystemExit("Check SSH keys, host verification and ports. See README.md.")
            print("Link lost. Retrying in 4 seconds. Commands are never replayed.")
            time.sleep(4)
    except KeyboardInterrupt:
        print("Tunnel stopped.")
    except (OSError, ValueError) as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
