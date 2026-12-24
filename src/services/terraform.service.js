
const fs = require("fs");
const path = require("path");

const TERRAFORM_REPO_PATH =
  process.env.TERRAFORM_REPO_PATH ||
  path.resolve(__dirname, "../../../../cloud-provisioner-terraform");

const TEMPLATE_PATH = path.join(
  TERRAFORM_REPO_PATH,
  "templates",
  "eks"
);

const STATE_BUCKET = process.env.TERRAFORM_STATE_BUCKET;

function validateConfig(config, targetRoleArn) {
  if (
    !config?.account ||
    !config?.network ||
    !config?.cluster ||
    !config?.nodeGroup
  ) {
    throw new Error("Incomplete EKS configuration.");
  }

  if (!STATE_BUCKET) {
    throw new Error("TERRAFORM_STATE_BUCKET is missing.");
  }

  if (!/^\d{12}$/.test(config.account.accountId)) {
    throw new Error("Invalid AWS account ID.");
  }

  if (!/^[a-z0-9][a-z0-9-]{0,99}$/.test(config.cluster.name)) {
    throw new Error("Invalid cluster name for Terraform configuration.");
  }

  const expectedRoleArn = new RegExp(
    `^arn:[^:]+:iam::${config.account.accountId}:role\\/.+$`
  );

  if (
    typeof targetRoleArn !== "string" ||
    !expectedRoleArn.test(targetRoleArn)
  ) {
    throw new Error(
      "Invalid target IAM role ARN for the selected AWS account."
    );
  }
}

function buildTerraformVariables(config, targetRoleArn) {
  const { account, network, cluster, nodeGroup } = config;

  const nodeLabels = {};

  for (const label of nodeGroup.labels || []) {
    if (label.key?.trim()) {
      nodeLabels[label.key.trim()] = label.value || "";
    }
  }

  const nodeTaints = (nodeGroup.taints || []).map(taint => ({
    key: taint.key,
    value: taint.value || "",
    effect: taint.effect
  }));

  const updateConfig = {};

  if (nodeGroup.updateConfig?.maxUnavailable > 0) {
    updateConfig.max_unavailable =
      nodeGroup.updateConfig.maxUnavailable;
  } else if (nodeGroup.updateConfig?.maxUnavailablePercentage > 0) {
    updateConfig.max_unavailable_percentage =
      nodeGroup.updateConfig.maxUnavailablePercentage;
  }

  return {
    target_role_arn: targetRoleArn,

    aws_region: account.region,
    cluster_name: cluster.name,
    kubernetes_version: cluster.kubernetesVersion,
    vpc_id: network.vpcId,
    subnet_ids: network.subnetIds,

    endpoint_public_access: cluster.endpointPublicAccess,
    endpoint_private_access: cluster.endpointPrivateAccess,

    node_group_name: nodeGroup.name,
    instance_type: nodeGroup.instanceType,
    capacity_type: nodeGroup.capacityType,

    min_size: nodeGroup.minSize,
    desired_size: nodeGroup.desiredSize,
    max_size: nodeGroup.maxSize,

    disk_size: nodeGroup.diskSize,
    ami_type: nodeGroup.amiType,

    node_labels: nodeLabels,
    node_taints: nodeTaints,

    update_config: updateConfig,

    cluster_logging_enabled: cluster.logging,

    remote_access_enabled: nodeGroup.remoteAccess?.enabled || false,
    ec2_key_pair: nodeGroup.remoteAccess?.enabled
      ? nodeGroup.remoteAccess.ec2KeyPair
      : null,
    remote_access_security_group_id: nodeGroup.remoteAccess?.enabled
      ? nodeGroup.remoteAccess.securityGroupId
      : null
  };
}

function generateBackendConfig(accountId, region, clusterName) {
  return `terraform {
  backend "s3" {
    bucket       = "${STATE_BUCKET}"
    key          = "${accountId}/${region}/${clusterName}/terraform.tfstate"
    region       = "${region}"
    encrypt      = true
    use_lockfile = true
  }
}
`;
}

function generateTerraformFiles(config, targetRoleArn) {
  validateConfig(config, targetRoleArn);

  const { account, cluster } = config;

  const clusterPath = [
    "configurations",
    account.accountId,
    account.region,
    cluster.name
  ].join("/");

  const files = [];

  const templateFiles = [
    "main.tf",
    "variables.tf",
    "versions.tf",
    "outputs.tf",
    ".terraform.lock.hcl"
  ];

  for (const fileName of templateFiles) {
    const sourcePath = path.join(TEMPLATE_PATH, fileName);

    if (!fs.existsSync(sourcePath)) {
      throw new Error(`Terraform template missing: ${fileName}`);
    }

    files.push({
      path: `${clusterPath}/${fileName}`,
      content: fs.readFileSync(sourcePath, "utf8")
    });
  }

  const terraformVariables = buildTerraformVariables(
    config,
    targetRoleArn
  );

  files.push({
    path: `${clusterPath}/backend.tf`,
    content: generateBackendConfig(
      account.accountId,
      account.region,
      cluster.name
    )
  });

  files.push({
    path: `${clusterPath}/terraform.tfvars.json`,
    content: JSON.stringify(terraformVariables, null, 2) + "\n"
  });

  return {
    clusterPath,
    files,
    terraformVariables
  };
}

module.exports = {
  generateTerraformFiles
};

