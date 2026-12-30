const express = require("express");
const router = express.Router();

const {
  getQueueStatus,
  getBuildStatus,
  getPipelineStages,
  getTerraformPlan
} = require("../services/jenkins.service");
// Check Jenkins queue status
router.get("/queue/:queueId", async (req, res) => {
  try {
    const queueUrl =
      `${process.env.JENKINS_URL}/queue/item/${req.params.queueId}/`;

    const result = await getQueueStatus(queueUrl);

    return res.status(200).json({
      success: true,
      queue: result
    });
  } catch (error) {
    console.error("Jenkins queue error:", error.message);

    return res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Check Jenkins build status
router.get("/build/:buildNumber", async (req, res) => {
  try {
    const result = await getBuildStatus(req.params.buildNumber);

    return res.status(200).json({
      success: true,
      build: result
    });
  } catch (error) {
    console.error("Jenkins build error:", error.message);

    return res.status(500).json({
      success: false,
      message: error.message
    });
  }
});
// Get Jenkins pipeline stage details
router.get("/build/:buildNumber/stages", async (req, res) => {
  try {
    const result = await getPipelineStages(req.params.buildNumber);

    return res.status(200).json({
      success: true,
      pipeline: result
    });
  } catch (error) {
    console.error("Jenkins pipeline stages error:", error.message);

    return res.status(500).json({
      success: false,
      message: error.message
    });
  }
});
// Get Terraform plan details
router.get("/build/:buildNumber/plan", async (req, res) => {
  try {
    const result = await getTerraformPlan(req.params.buildNumber);

    return res.status(200).json({
      success: true,
      plan: result
    });
  } catch (error) {
    console.error("Terraform plan retrieval error:", error.message);

    return res.status(500).json({
      success: false,
      message: error.message
    });
  }
});
module.exports = router;
