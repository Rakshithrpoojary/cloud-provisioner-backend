const express = require("express");
const crypto = require("crypto");

const { accounts, environments } = require("../config/database");

const router = express.Router();

// Create environment
router.post("/", (req, res) => {
  try {
    const { environmentName, description, accountId } = req.body;

    if (!environmentName || !accountId) {
      return res.status(400).json({
        success: false,
        message: "Environment name and AWS account are required"
      });
    }

    const name = environmentName.trim();

    if (!name || name.length > 50) {
      return res.status(400).json({
        success: false,
        message: "Environment name must be between 1 and 50 characters"
      });
    }

    const account = accounts.find(item => item.id === accountId);

    if (!account) {
      return res.status(404).json({
        success: false,
        message: "AWS account not found. Connect the account first."
      });
    }

    const duplicate = environments.find(
      item => item.environmentName.toLowerCase() === name.toLowerCase()
    );

    if (duplicate) {
      return res.status(409).json({
        success: false,
        message: "An environment with this name already exists"
      });
    }

    const environment = {
      id: crypto.randomUUID(),
      environmentName: name,
      description: description || "",
      accountId: account.id,
      accountName: account.accountName,
      awsAccountId: account.accountId,
      status: "ACTIVE",
      createdAt: new Date().toISOString()
    };

    environments.push(environment);

    return res.status(201).json({
      success: true,
      message: "Environment created successfully",
      environment
    });

  } catch (error) {
    console.error("Environment creation failed:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to create environment"
    });
  }
});

// List environments
router.get("/", (req, res) => {
  return res.json({
    success: true,
    environments
  });
});

// Get one environment
router.get("/:id", (req, res) => {
  const environment = environments.find(
    item => item.id === req.params.id
  );

  if (!environment) {
    return res.status(404).json({
      success: false,
      message: "Environment not found"
    });
  }

  return res.json({
    success: true,
    environment
  });
});

// Update environment
router.put("/:id", (req, res) => {
  const environment = environments.find(
    item => item.id === req.params.id
  );

  if (!environment) {
    return res.status(404).json({
      success: false,
      message: "Environment not found"
    });
  }

  const { environmentName, description, accountId } = req.body;

  if (environmentName !== undefined) {
    const name = environmentName.trim();

    if (!name || name.length > 50) {
      return res.status(400).json({
        success: false,
        message: "Environment name must be between 1 and 50 characters"
      });
    }

    const duplicate = environments.find(
      item => item.id !== environment.id &&
        item.environmentName.toLowerCase() === name.toLowerCase()
    );

    if (duplicate) {
      return res.status(409).json({
        success: false,
        message: "An environment with this name already exists"
      });
    }

    environment.environmentName = name;
  }

  if (description !== undefined) {
    environment.description = description;
  }

  if (accountId !== undefined) {
    const account = accounts.find(item => item.id === accountId);

    if (!account) {
      return res.status(404).json({
        success: false,
        message: "AWS account not found"
      });
    }

    environment.accountId = account.id;
    environment.accountName = account.accountName;
    environment.awsAccountId = account.accountId;
  }

  environment.updatedAt = new Date().toISOString();

  return res.json({
    success: true,
    message: "Environment updated successfully",
    environment
  });
});

// Delete environment
router.delete("/:id", (req, res) => {
  const index = environments.findIndex(
    item => item.id === req.params.id
  );

  if (index === -1) {
    return res.status(404).json({
      success: false,
      message: "Environment not found"
    });
  }

  environments.splice(index, 1);

  return res.json({
    success: true,
    message: "Environment deleted successfully"
  });
});

module.exports = router;
