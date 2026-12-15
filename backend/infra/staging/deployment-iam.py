"""Install or verify the dedicated Npay deployment, CloudFormation and EC2 identities."""
import argparse
import json
import subprocess

ACCOUNT = "277601384303"
REGION = "eu-north-1"
STACK = "npay-staging-replacement"
PATH = "/npay/staging/"
IAM = f"arn:aws:iam::{ACCOUNT}:"
EC2 = f"arn:aws:ec2:{REGION}:{ACCOUNT}:"
CF = f"arn:aws:cloudformation:{REGION}:{ACCOUNT}:"
RDS = f"arn:aws:rds:{REGION}:{ACCOUNT}:"
SECRET = f"arn:aws:secretsmanager:{REGION}:{ACCOUNT}:secret:"
LOG = f"arn:aws:logs:{REGION}:{ACCOUNT}:log-group:/npay/staging/services"
HOST = "npay-staging-host"
EXEC = "npay-staging-cloudformation"
DEPLOY = "npay-staging-deploy"
BUCKET = "npay-staging-artifacts-non0iptat8gr"


def role(name):
    return IAM + "role" + PATH + name


def allow(actions, resources, conditions=None):
    result = {"Effect": "Allow", "Action": actions.split(), "Resource": resources}
    if conditions:
        result["Condition"] = conditions
    return result


def policy(statements):
    return {"Version": "2012-10-17", "Statement": statements}


def trust(kind, principal):
    return policy([{"Effect": "Allow", "Principal": {kind: principal}, "Action": "sts:AssumeRole"}])


def documents():
    project = {"StringEquals": {"ec2:ResourceTag/NpayEnvironment": "staging"}}
    creating = {"StringEquals": {"aws:RequestTag/NpayEnvironment": "staging"}}
    services = [SECRET + "/npay/staging/" + n + "-??????" for n in ("api", "worker", "migration")]
    runtime = [
        allow("ssm:UpdateInstanceInformation ssmmessages:CreateControlChannel ssmmessages:CreateDataChannel "
              "ssmmessages:OpenControlChannel ssmmessages:OpenDataChannel", "*"),
        allow("secretsmanager:GetSecretValue", services[:2]),
        allow("s3:GetObject", f"arn:aws:s3:::{BUCKET}/releases/*"),
        allow("logs:DescribeLogStreams", LOG),
        allow("logs:CreateLogStream logs:PutLogEvents", LOG + ":log-stream:*"),
    ]
    network = [
        ("Vpc", "vpc"), ("Subnet", "subnet"), ("RouteTable", "route-table"),
        ("InternetGateway", "internet-gateway"), ("SecurityGroup", "security-group"),
        ("LaunchTemplate", "launch-template"),
    ]
    execution = [
        allow("ec2:DescribeVpcs ec2:DescribeVpcAttribute ec2:DescribeSubnets ec2:DescribeAvailabilityZones "
              "ec2:DescribeRouteTables ec2:DescribeInternetGateways ec2:DescribeSecurityGroups "
              "ec2:DescribeSecurityGroupRules ec2:DescribeLaunchTemplates ec2:DescribeLaunchTemplateVersions "
              "ec2:DescribeInstances ec2:DescribeInstanceAttribute ec2:DescribeInstanceStatus ec2:DescribeImages "
              "ec2:DescribeAddresses ec2:DescribeVolumes ec2:DescribeTags ec2:DescribeNetworkInterfaces "
              "ec2:DescribeInstanceCreditSpecifications ec2:DescribeIamInstanceProfileAssociations "
              "ec2:DescribeAccountAttributes ec2:DescribeNetworkAcls ec2:DescribeVpcEncryptionControls", "*"),
        allow("iam:PassRole", role(HOST), {"StringEquals": {"iam:PassedToService": "ec2.amazonaws.com"}}),
        allow("iam:GetInstanceProfile", IAM + "instance-profile" + PATH + HOST),
        allow("iam:CreateServiceLinkedRole", IAM + "role/aws-service-role/rds.amazonaws.com/AWSServiceRoleForRDS",
              {"StringEquals": {"iam:AWSServiceName": "rds.amazonaws.com"}}),
        allow("iam:GetRole", IAM + "role/aws-service-role/rds.amazonaws.com/AWSServiceRoleForRDS"),
    ]
    for resource, noun in network:
        execution.extend([allow("ec2:Create" + resource, EC2 + noun + "/*", creating),
                          allow("ec2:Delete" + resource, EC2 + noun + "/*", project)])
    execution += [
        allow("ec2:CreateSubnet ec2:CreateRouteTable ec2:CreateSecurityGroup ec2:ModifyVpcAttribute",
              EC2 + "vpc/*", project),
        allow("ec2:AttachInternetGateway ec2:DetachInternetGateway",
              [EC2 + "vpc/*", EC2 + "internet-gateway/*"], project),
        allow("ec2:ModifySubnetAttribute", EC2 + "subnet/*", project),
        allow("ec2:AssociateRouteTable ec2:DisassociateRouteTable ec2:ReplaceRouteTableAssociation ec2:CreateRoute ec2:DeleteRoute",
              [EC2 + "route-table/*", EC2 + "subnet/*"], project),
        allow("ec2:AuthorizeSecurityGroupIngress ec2:RevokeSecurityGroupIngress ec2:AuthorizeSecurityGroupEgress "
              "ec2:RevokeSecurityGroupEgress", EC2 + "security-group/*", project),
        allow("ec2:CreateTags", EC2 + "*", {"StringLike": {"ec2:CreateAction":
              ["Create" + k for k, _ in network] + ["RunInstances", "AllocateAddress"]}}),
        allow("ec2:CreateTags ec2:DeleteTags", EC2 + "*", project),
        allow("ec2:RunInstances", f"arn:aws:ec2:{REGION}::image/ami-0c493332ee719c860"),
        allow("ec2:RunInstances", [EC2 + n + "/*" for n in ("subnet", "security-group", "launch-template")], project),
        allow("ec2:RunInstances", [EC2 + n + "/*" for n in ("network-interface", "volume")]),
        allow("ec2:RunInstances", EC2 + "instance/*", {"StringEquals": {
            "ec2:InstanceType": "t3.small", "aws:RequestTag/NpayEnvironment": "staging",
            "ec2:MetadataHttpTokens": "required"}}),
        allow("ec2:TerminateInstances ec2:ModifyInstanceCreditSpecification", EC2 + "instance/*", project),
        allow("ec2:AllocateAddress", EC2 + "elastic-ip/*", creating),
        allow("ec2:AssociateAddress ec2:DisassociateAddress ec2:ReleaseAddress",
              [EC2 + n + "/*" for n in ("elastic-ip", "instance")], project),
        allow("rds:DescribeDBInstances rds:DescribeDBSubnetGroups rds:DescribeDBParameterGroups "
              "rds:DescribeDBParameters rds:DescribeDBSnapshots rds:DescribeEngineDefaultParameters "
              "rds:DescribeDBInstanceAutomatedBackups rds:DescribeEvents", "*"),
        allow("rds:CreateDBInstance rds:DeleteDBInstance rds:CreateDBSubnetGroup rds:DeleteDBSubnetGroup "
              "rds:CreateDBParameterGroup rds:DeleteDBParameterGroup rds:ModifyDBParameterGroup "
              "rds:ListTagsForResource rds:AddTagsToResource rds:RemoveTagsFromResource rds:CreateDBSnapshot",
              [RDS + n for n in ("db:npay-staging", "pg:npay-staging-pg17", "subgrp:npay-staging-data",
                                  "snapshot:npay-staging*")]),
        allow("secretsmanager:CreateSecret secretsmanager:DeleteSecret secretsmanager:TagResource "
              "secretsmanager:DescribeSecret secretsmanager:UntagResource", services),
        allow("secretsmanager:CreateSecret secretsmanager:TagResource",
              SECRET + "rds!db-*", {"ForAnyValue:StringEquals": {"aws:CalledVia": "rds.amazonaws.com"}}),
        allow("kms:DescribeKey", f"arn:aws:kms:{REGION}:{ACCOUNT}:key/*",
              {"ForAnyValue:StringEquals": {"kms:ResourceAliases": ["alias/aws/rds", "alias/aws/secretsmanager"]}}),
        allow("kms:CreateGrant", f"arn:aws:kms:{REGION}:{ACCOUNT}:key/*", {
            "Bool": {"kms:GrantIsForAWSResource": "true"},
            "StringEquals": {"kms:ViaService": [f"rds.{REGION}.amazonaws.com", f"secretsmanager.{REGION}.amazonaws.com"]},
            "ForAnyValue:StringEquals": {"kms:ResourceAliases": ["alias/aws/rds", "alias/aws/secretsmanager"]}}),
        allow("logs:DescribeLogGroups", "*"),
        allow("logs:CreateLogGroup logs:DeleteLogGroup logs:PutRetentionPolicy logs:TagResource "
              "logs:ListTagsForResource logs:UntagResource", [LOG, LOG + ":*"]),
    ]
    for statements in (execution, runtime):
        services_in_policy = sorted({action.split(":")[0] + ":*" for entry in statements
                                     for action in entry["Action"] if not action.startswith("iam:")})
        statements.append({"Effect": "Deny", "Action": services_in_policy, "Resource": "*",
                           "Condition": {"StringNotEquals": {"aws:RequestedRegion": REGION}}})
    deployment = [
        allow("cloudformation:CreateChangeSet", CF + "stack/" + STACK + "/*",
              {"StringEquals": {"cloudformation:RoleArn": role(EXEC)},
               "StringLike": {"cloudformation:ChangeSetName": "npay-secure-*"}}),
        allow("cloudformation:DescribeChangeSet cloudformation:ExecuteChangeSet",
              CF + "stack/" + STACK + "/*", {"StringLike": {"cloudformation:ChangeSetName": "npay-secure-*"}}),
        allow("cloudformation:DescribeStacks cloudformation:DescribeStackEvents cloudformation:GetTemplate",
              CF + "stack/" + STACK + "/*"),
        allow("iam:PassRole", role(EXEC), {"StringEquals": {"iam:PassedToService": "cloudformation.amazonaws.com"}}),
    ]
    return {
        HOST: (trust("Service", "ec2.amazonaws.com"), policy(runtime)),
        EXEC: (trust("Service", "cloudformation.amazonaws.com"), policy(execution)),
        DEPLOY: (trust("AWS", IAM + "role/managed/AccountFullAccessRole"), policy(deployment)),
    }


def aws(service, action, *args, optional=False):
    cmd = ["aws", "--profile", "npay-staging", "--region", REGION, "--no-cli-pager",
           "--output", "json", service, action, *args]
    result = subprocess.run(cmd, capture_output=True, text=True, check=False)
    if result.returncode:
        if optional and "NoSuchEntity" in result.stderr:
            return None
        raise SystemExit(result.stderr.strip())
    return json.loads(result.stdout) if result.stdout.strip() else {}


def install():
    if aws("sts", "get-caller-identity")["Account"] != ACCOUNT:
        raise SystemExit("Unexpected AWS account")
    for name, (trusted, permissions) in documents().items():
        args = ("--role-name", name)
        current = aws("iam", "get-role", *args, optional=True)
        if current is None:
            aws("iam", "create-role", *args, "--path", PATH, "--tags", "Key=NpayEnvironment,Value=staging",
                "--assume-role-policy-document", json.dumps(trusted))
            current = aws("iam", "get-role", *args)
        if current["Role"]["Arn"] != role(name) or current["Role"]["AssumeRolePolicyDocument"] != trusted:
            raise SystemExit("Unexpected owner/path or trust for " + name)
        if aws("iam", "list-attached-role-policies", *args)["AttachedPolicies"] or set(
                aws("iam", "list-role-policies", *args)["PolicyNames"]) - {"NpayStaging"}:
            raise SystemExit("Unexpected permissions on " + name)
        if (aws("iam", "get-role-policy", *args, "--policy-name", "NpayStaging", optional=True) or {}).get("PolicyDocument") != permissions:
            aws("iam", "put-role-policy", *args, "--policy-name", "NpayStaging", "--policy-document", json.dumps(permissions))
        if aws("iam", "get-role-policy", *args, "--policy-name", "NpayStaging")["PolicyDocument"] != permissions:
            raise SystemExit("Policy verification failed for " + name)
        print("Verified", name, flush=True)
    args = ("--instance-profile-name", HOST)
    profile = aws("iam", "get-instance-profile", *args, optional=True)
    if profile is None:
        profile = aws("iam", "create-instance-profile", *args, "--path", PATH)
    if profile["InstanceProfile"]["Path"] != PATH:
        raise SystemExit("Unexpected instance profile path")
    if not profile["InstanceProfile"]["Roles"]:
        aws("iam", "add-role-to-instance-profile", *args, "--role-name", HOST)
    roles = aws("iam", "get-instance-profile", *args)["InstanceProfile"]["Roles"]
    if [item["Arn"] for item in roles] != [role(HOST)]:
        raise SystemExit("Unexpected instance profile membership")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--install", action="store_true", required=True)
    parser.parse_args()
    install()
