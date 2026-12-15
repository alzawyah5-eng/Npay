#!/usr/bin/env python3
"""Fetch only the two stage runtime bundles. Executed by the root oneshot."""
import json
import os
import pathlib
import re
import subprocess
import tempfile

directory = pathlib.Path("/run/npay-secrets")
directory.mkdir(mode=0o700, exist_ok=True)
for service in ("api", "worker"):
    result = subprocess.run(["aws", "secretsmanager", "get-secret-value", "--secret-id",
                             "/npay/staging/" + service, "--query", "SecretString",
                             "--output", "text", "--no-cli-pager"], capture_output=True, check=True)
    values = json.loads(result.stdout)
    if values.get("NPAY_ENV") != "staging":
        raise ValueError("Expected a staging secret")
    with tempfile.NamedTemporaryFile(dir=directory, mode="w", delete=False) as output:
        for name, value in values.items():
            if not re.fullmatch(r"(NPAY_[A-Z0-9_]+|N_PAY_DB_URL|NODE_ENV|PORT)", name):
                raise ValueError("Unexpected environment variable")
            if not isinstance(value, str) or not re.fullmatch(r"[a-zA-Z0-9.:/@_%+=-]+", value):
                raise ValueError("Unexpected environment value")
            output.write(f"{name}={value}\n")
    os.replace(output.name, directory / (service + ".env"))
