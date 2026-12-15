"""Operator-side Npay staging archive and isolated recovery drill."""
import argparse
import hashlib
import ipaddress
import os
from pathlib import Path
import re
import subprocess
import tempfile


def pg(tool, *args):
    return [str(Path(os.environ.get("PG_BIN", "")) / tool), *args]


def sql(statement):
    return subprocess.check_output(
        pg("psql", "-XAtw", "-v", "ON_ERROR_STOP=1", "-c", statement), text=True
    ).strip()


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def check_target(recovery):
    db = os.environ.get("PGDATABASE", "")
    valid = re.fullmatch(r"npay_restore_[a-z0-9_]{1,40}", db) if recovery else db == "npay_staging"
    instance = r"npay-staging(?:-recovery)?" if recovery else "npay-staging"
    if not valid or not re.fullmatch(
        instance + r"\.[a-z0-9]+\.eu-north-1\.rds\.amazonaws\.com",
        os.environ.get("PGHOST", ""),
    ):
        raise ValueError("Expected the Npay Stockholm endpoint and staging or isolated recovery database")
    if not Path(os.environ.get("PGSSLROOTCERT", "")).is_file():
        raise ValueError("Set PGSSLROOTCERT to the trusted RDS CA bundle")
    for name in ("PGSERVICE", "PGSERVICEFILE", "PGOPTIONS"):
        os.environ.pop(name, None)
    port = os.environ.get("NPAY_SSM_LOCAL_PORT", "5432")
    if port != "5432" and not (port.isascii() and port.isdigit() and 1024 <= int(port) <= 65535
                               and ipaddress.ip_address(os.environ.get("PGHOSTADDR", "")).is_loopback):
        raise ValueError("A forwarded port requires a loopback PGHOSTADDR")
    os.environ.update(PGSSLMODE="verify-full", PGGSSENCMODE="disable", PGPORT=port,
                      PGUSER="npay_provisioner", PGCONNECT_TIMEOUT="10")
    facts = sql("""SELECT current_database(), session_user, current_setting('server_version_num')::int/10000,
                    ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()""")
    if facts != f"{db}|npay_provisioner|17|t":
        raise ValueError("PostgreSQL target, role or TLS check failed")
    if recovery and sql("""SELECT EXISTS (SELECT FROM pg_namespace WHERE nspname !~ '^pg_'
            AND nspname NOT IN ('public','information_schema')) OR EXISTS
            (SELECT FROM pg_class WHERE relnamespace='public'::regnamespace) OR EXISTS
            (SELECT FROM pg_database d, aclexplode(coalesce(d.datacl, acldefault('d',d.datdba))) a
             WHERE datname=current_database() AND grantee=0 AND privilege_type='CONNECT')""") != "f":
        raise ValueError("Recovery requires an empty database with PUBLIC CONNECT revoked")
    return db


def backup(args, openssl):
    check_target(False)
    # Keep the unencrypted dump in a pipe. Publish only if both processes succeed.
    with tempfile.TemporaryDirectory(dir=args.archive.parent) as staging:
        partial = Path(staging) / "archive.cms"
        with subprocess.Popen(pg("pg_dump", "-w", "-Fc"), stdout=subprocess.PIPE) as producer:
            try:
                subprocess.run([openssl, "cms", "-encrypt", "-binary", "-aes-256-gcm",
                                "-outform", "DER", "-out", str(partial), "-recip", args.cert,
                                "-keyopt", "rsa_padding_mode:oaep", "-keyopt", "rsa_oaep_md:sha256"],
                               stdin=producer.stdout, check=True)
            finally:
                producer.stdout.close()
            if producer.wait():
                raise ValueError("pg_dump failed; archive discarded")
        os.link(partial, args.archive)  # atomic, exclusive publication on the operator filesystem
    print(digest(args.archive))


def restore(args, openssl):
    if not re.fullmatch("[a-f0-9]{64}", args.sha256) or digest(args.archive) != args.sha256:
        raise ValueError("Archive differs from the independently recorded SHA-256")
    db = check_target(True)
    with tempfile.TemporaryDirectory(dir=args.scratch) as staging:
        plain = Path(staging) / "recovery.dump"
        passphrase = ["-passin", "stdin"] if args.key_pass_stdin else []
        subprocess.run([openssl, "cms", "-decrypt", "-binary", "-inform", "DER", "-in",
                        str(args.archive), "-inkey", args.key, *passphrase, "-out", str(plain)], check=True)
        subprocess.run(pg("pg_restore", "--single-transaction", "--exit-on-error", "-w",
                          "--dbname", db, str(plain)), check=True)
    print("Recovered into", db)


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    actions = parser.add_subparsers(dest="action", required=True)
    create = actions.add_parser("backup")
    create.add_argument("--cert", required=True)
    recover = actions.add_parser("restore")
    recover.add_argument("--key", required=True)
    recover.add_argument("--key-pass-stdin", action="store_true", help="Read the private key passphrase from standard input")
    recover.add_argument("--scratch", required=True, help="Private encrypted scratch directory or tmpfs")
    recover.add_argument("--sha256", required=True)
    for command in (create, recover):
        command.add_argument("--archive", required=True, type=Path)
    args = parser.parse_args()
    try:
        (backup if args.action == "backup" else restore)(args, os.environ.get("OPENSSL", "openssl"))
    except (ValueError, OSError, subprocess.CalledProcessError) as error:
        parser.exit(1, f"{error}\n")
