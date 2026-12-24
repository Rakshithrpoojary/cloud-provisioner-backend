
const express = require("express");
const crypto = require("crypto");
const {
  verifyAwsAccount,
  getAwsRegions,
  getAwsVpcs,
  getAwsSubnets} = require("../services/aws.service");
const router = express.Router();
const { accounts } = require("../config/database");


router.post("/", async (req, res) => {
  try {
    const { accountName, accountId, roleArn } = req.body;

    if (!accountName || !accountId || !roleArn) {
      return res.status(400).json({
        success: false,
        message: "Account name, Account ID and Role ARN are required"
      });
    }

    if (!/^\d{12}$/.test(accountId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid AWS Account ID"
      });
    }

    const roleArnPattern =
      /^arn:aws:iam::\d{12}:role\/[\w+=,.@/-]+$/;

    if (!roleArnPattern.test(roleArn) ||
        roleArn.split(":")[4] !== accountId) {
      return res.status(400).json({
        success: false,
        message: "Invalid Role ARN or account ID mismatch"
      });
    }

    const externalId = crypto.randomUUID();

    // Verify access using AWS STS
    const identity = await verifyAwsAccount(roleArn, externalId);

    if (identity.accountId !== accountId) {
      return res.status(400).json({
        success: false,
        message: "AWS account ID verification failed"
      });
    }

    const account = {
      id: crypto.randomUUID(),
      accountName,
      accountId,
      roleArn,
      externalId,
      status: "CONNECTED",
      verifiedArn: identity.arn,
      createdAt: new Date().toISOString()
    };

    accounts.push(account);

    return res.status(201).json({
      success: true,
      message: "AWS account connected successfully",
      account
    });

  } catch (error) {
    console.error("AWS account verification failed:", error.message);

    return res.status(502).json({
      success: false,
      message: "Unable to verify AWS account. Check the role trust policy and permissions."
    });
  }
});

router.get("/", (req, res) => {
  res.json({
    success: true,
    accounts
  });
});
router.get("/:id/regions", async (req, res) => {
  try {
    const account = accounts.find(
      (item) => item.id === req.params.id
    );

    if (!account) {
      return res.status(404).json({
        success: false,
        message: "AWS account not found"
      });
    }

    const regions = await getAwsRegions(
      account.roleArn,
      account.externalId
    );

    return res.json({
      success: true,
      accountName: account.accountName,
      regions
    });

  } catch (error) {
    console.error("Region discovery failed:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve AWS regions"
    });
  }
});

router.get("/:id/vpcs", async (req, res) => {
  try {
    const account = accounts.find(
      (item) => item.id === req.params.id
    );

    if (!account) {
      return res.status(404).json({
        success: false,
        message: "AWS account not found"
      });
    }

    const { region } = req.query;

    if (!region) {
      return res.status(400).json({
        success: false,
        message: "AWS region is required"
      });
    }

    const vpcs = await getAwsVpcs(
      account.roleArn,
      account.externalId,
      region
    );

    return res.json({
      success: true,
      accountName: account.accountName,
      region,
      vpcs
    });

  } catch (error) {
    console.error("VPC discovery failed:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve AWS VPCs"
    });
  }
});
router.get("/:id/subnets", async (req, res) => {
  try {
    const account = accounts.find(item => item.id === req.params.id);

    if (!account) {
      return res.status(404).json({
        success: false,
        message: "AWS account not found"
      });
    }

    const { region, vpcId } = req.query;

    if (!region || !vpcId) {
      return res.status(400).json({
        success: false,
        message: "AWS region and VPC ID are required"
      });
    }

    const subnets = await getAwsSubnets(
      account.roleArn,
      account.externalId,
      region,
      vpcId
    );

    return res.json({
      success: true,
      accountName: account.accountName,
      region,
      vpcId,
      subnets
    });

  } catch (error) {
    console.error("Subnet discovery failed:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve AWS subnets"
    });
  }
});
module.exports = router;

