const express = require("express");
const router = express.Router();

const { accounts } = require("../config/database");

const {
  getAwsVpcs,
  getAwsSubnets
} = require("../services/aws.service");

const {
  generateTerraformFiles
} = require("../services/terraform.service");

const {
  commitFiles
} = require("../services/github.service");

const {
  triggerBuild
} = require("../services/jenkins.service");

router.post("/config", async (req, res) => {
  try {
    const config = req.body;

    if (!config || typeof config !== "object" || Array.isArray(config)) {
      return res.status(400).json({
        success: false,
        message: "Invalid cluster configuration."
      });
    }

    const { account, network, cluster, nodeGroup } = config;

    // 1. AWS Account Validation
    if (
      !account ||
      !/^\d{12}$/.test(account.accountId || "") ||
      !account.region ||
      !account.accountRecordId
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid AWS account configuration."
      });
    }

    const connectedAccount = accounts.find(
      item => item.id === account.accountRecordId
    );

    if (!connectedAccount) {
      return res.status(404).json({
        success: false,
        message: "AWS account not found."
      });
    }

    if (connectedAccount.status !== "CONNECTED") {
      return res.status(403).json({
        success: false,
        message: "AWS account is not connected."
      });
    }

    if (connectedAccount.accountId !== account.accountId) {
      return res.status(403).json({
        success: false,
        message: "AWS account ID does not match the connected account."
      });
    }

    // 2. Network Validation
    if (
      !network ||
      !network.vpcId ||
      !Array.isArray(network.subnetIds) ||
      network.subnetIds.length < 2 ||
      new Set(network.subnetIds).size !== network.subnetIds.length
    ) {
      return res.status(400).json({
        success: false,
        message: "Select a VPC and at least two unique subnets."
      });
    }

    const vpcs = await getAwsVpcs(
      connectedAccount.roleArn,
      connectedAccount.externalId,
      account.region
    );

    const selectedVpc = vpcs.find(
      vpc => vpc.vpcId === network.vpcId
    );

    if (!selectedVpc || selectedVpc.state !== "available") {
      return res.status(400).json({
        success: false,
        message: "Selected VPC does not exist or is unavailable."
      });
    }

    const awsSubnets = await getAwsSubnets(
      connectedAccount.roleArn,
      connectedAccount.externalId,
      account.region,
      network.vpcId
    );

    const selectedSubnets = awsSubnets.filter(
      subnet => network.subnetIds.includes(subnet.subnetId)
    );

    if (selectedSubnets.length !== network.subnetIds.length) {
      return res.status(400).json({
        success: false,
        message: "One or more selected subnets do not belong to the selected VPC."
      });
    }

    if (selectedSubnets.some(subnet => subnet.state !== "available")) {
      return res.status(400).json({
        success: false,
        message: "One or more selected subnets are unavailable."
      });
    }

    const availabilityZones = new Set(
      selectedSubnets.map(subnet => subnet.availabilityZone)
    );

    if (availabilityZones.size < 2) {
      return res.status(400).json({
        success: false,
        message: "Select subnets from at least two Availability Zones."
      });
    }

    // 3. EKS Cluster Validation
    const validClusterName = /^[a-z0-9][a-z0-9-]{0,99}$/;

    if (
      !cluster ||
      !validClusterName.test(cluster.name || "") ||
      !cluster.kubernetesVersion ||
      typeof cluster.endpointPublicAccess !== "boolean" ||
      typeof cluster.endpointPrivateAccess !== "boolean" ||
      typeof cluster.logging !== "boolean"
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid EKS cluster configuration. Use lowercase letters, numbers and hyphens for the cluster name."
      });
    }

    if (
      !cluster.endpointPublicAccess &&
      !cluster.endpointPrivateAccess
    ) {
      return res.status(400).json({
        success: false,
        message: "At least one cluster endpoint access option must be enabled."
      });
    }

    // 4. Node Group Validation
    const validNodeGroupName = /^[A-Za-z0-9][A-Za-z0-9_-]{0,62}$/;

    if (
      !nodeGroup ||
      !validNodeGroupName.test(nodeGroup.name || "") ||
      !nodeGroup.instanceType ||
      !Number.isInteger(nodeGroup.minSize) ||
      !Number.isInteger(nodeGroup.desiredSize) ||
      !Number.isInteger(nodeGroup.maxSize) ||
      nodeGroup.minSize < 0 ||
      nodeGroup.minSize > nodeGroup.desiredSize ||
      nodeGroup.desiredSize > nodeGroup.maxSize ||
      !Number.isInteger(nodeGroup.diskSize) ||
      nodeGroup.diskSize < 1 ||
      nodeGroup.diskSize > 200 ||
      !["ON_DEMAND", "SPOT"].includes(nodeGroup.capacityType) ||
      !nodeGroup.amiType
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid node group configuration."
      });
    }

    // 5. Labels and Taints Validation
    if (
      !Array.isArray(nodeGroup.labels) ||
      !Array.isArray(nodeGroup.taints)
    ) {
      return res.status(400).json({
        success: false,
        message: "Labels and taints must be arrays."
      });
    }

    // 6. Remote Access Validation
    if (
      nodeGroup.remoteAccess?.enabled &&
      (
        !nodeGroup.remoteAccess.ec2KeyPair ||
        !nodeGroup.remoteAccess.securityGroupId
      )
    ) {
      return res.status(400).json({
        success: false,
        message: "SSH key pair and security group are required."
      });
    }

    // 7. Generate Terraform Files
    // 7. Generate Terraform Files
	const generated = generateTerraformFiles(
  	config,
  	connectedAccount.roleArn
	);
    // 8. Commit Terraform Files to GitHub
    const githubResult = await commitFiles(
      generated.files,
      `Provision EKS configuration: ${cluster.name}`
    );
	const requestId = require("crypto").randomUUID();

	const jenkinsResult = await triggerBuild({
  	CONFIG_PATH: generated.clusterPath,
  	TARGET_COMMIT: githubResult.commitSha,
  	REQUEST_ID: requestId
	});

	console.log("Jenkins build triggered:", {
  	requestId,
  	queueUrl: jenkinsResult.queueUrl
	});    
	  console.log("Terraform configuration committed:", {
      clusterPath: generated.clusterPath,
      commitSha: githubResult.commitSha,
      repository: githubResult.repository
    });

    return res.status(200).json({
  success: true,
  message: "EKS configuration committed and Jenkins pipeline triggered successfully.",
  clusterPath: generated.clusterPath,
  github: githubResult,
  jenkins: {
    ...jenkinsResult,
    requestId
  },
  config
	});
  } catch (error) {
    console.error("EKS configuration error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to generate or commit EKS configuration.",
      error: error.message
    });
  }
});

module.exports = router;
