
const JENKINS_URL = process.env.JENKINS_URL;
const JENKINS_USER = process.env.JENKINS_USER;
const JENKINS_API_TOKEN = process.env.JENKINS_API_TOKEN;

function getAuthHeader() {
  if (!JENKINS_URL || !JENKINS_USER || !JENKINS_API_TOKEN) {
    throw new Error("Jenkins environment variables are missing");
  }

  const credentials = `${JENKINS_USER}:${JENKINS_API_TOKEN}`;

  return `Basic ${Buffer.from(credentials).toString("base64")}`;
}

async function getCrumb() {
  const response = await fetch(
    `${JENKINS_URL.replace(/\/$/, "")}/crumbIssuer/api/json`,
    {
      headers: {
        Authorization: getAuthHeader()
      }
    }
  );

  if (response.status === 404) {
    return null;
  }

  if (!response.ok) {
    throw new Error(`Jenkins crumb request failed: ${response.status}`);
  }

  return response.json();
}

async function triggerBuild(parameters) {
  const { CONFIG_PATH, TARGET_COMMIT, REQUEST_ID } = parameters;

  if (!CONFIG_PATH || !TARGET_COMMIT || !REQUEST_ID) {
    throw new Error("Missing Jenkins build parameters");
  }

  if (!/^configurations\/[A-Za-z0-9_./-]+$/.test(CONFIG_PATH) ||
      CONFIG_PATH.includes("..")) {
    throw new Error("Invalid Terraform configuration path");
  }

  if (!/^[a-fA-F0-9]{40}$/.test(TARGET_COMMIT)) {
    throw new Error("Invalid Git commit SHA");
  }

  const crumb = await getCrumb();

  const headers = {
    Authorization: getAuthHeader(),
    "Content-Type": "application/x-www-form-urlencoded"
  };

  if (crumb) {
    headers[crumb.crumbRequestField] = crumb.crumb;
  }

  const body = new URLSearchParams({
    CONFIG_PATH,
    TARGET_COMMIT,
    REQUEST_ID
  });

  const response = await fetch(
    `${JENKINS_URL.replace(/\/$/, "")}/job/cloud-provisioner-eks/buildWithParameters`,
    {
      method: "POST",
      headers,
      body
    }
  );

  if (response.status !== 201) {
    throw new Error(`Jenkins build trigger failed: HTTP ${response.status}`);
  }

  return {
    success: true,
    message: "Jenkins build triggered successfully",
    queueUrl: response.headers.get("location")
  };
}
async function jenkinsGet(url) {
  const response = await fetch(url, {
    headers: {
      Authorization: getAuthHeader()
    }
  });

  if (!response.ok) {
    throw new Error(`Jenkins API failed: HTTP ${response.status}`);
  }

  return response.json();
}

async function getQueueStatus(queueUrl) {
  const match = queueUrl?.match(/\/queue\/item\/(\d+)\/?$/);

  if (!match) {
    throw new Error("Invalid Jenkins queue URL");
  }

  const queueId = match[1];

  const queue = await jenkinsGet(
    `${JENKINS_URL.replace(/\/$/, "")}/queue/item/${queueId}/api/json`
  );

  if (!queue.executable) {
    return {
      status: queue.cancelled ? "CANCELLED" : "QUEUED",
      queueId
    };
  }

  return {
    status: "STARTED",
    queueId,
    buildNumber: queue.executable.number
  };
}

async function getBuildStatus(buildNumber) {
  if (!/^\d+$/.test(String(buildNumber))) {
    throw new Error("Invalid Jenkins build number");
  }

  const build = await jenkinsGet(
    `${JENKINS_URL.replace(/\/$/, "")}/job/cloud-provisioner-eks/${buildNumber}/api/json`
  );

  return {
    buildNumber: build.number,
    building: build.building,
    result: build.result,
    status: build.building ? "RUNNING" : build.result,
    url: build.url,
    duration: build.duration,
    timestamp: build.timestamp
  };
}
async function getPipelineStages(buildNumber) {
  if (!/^\d+$/.test(String(buildNumber))) {
    throw new Error("Invalid Jenkins build number");
  }

  const url =
    `${JENKINS_URL.replace(/\/$/, "")}/job/cloud-provisioner-eks/${buildNumber}/wfapi/describe`;

  return jenkinsGet(url);
}

async function getTerraformPlan(buildNumber) {
  if (!/^\d+$/.test(String(buildNumber))) {
    throw new Error("Invalid Jenkins build number");
  }

  const baseUrl = JENKINS_URL.replace(/\/$/, "");

  // Get the build details and archived artifact information
  const build = await jenkinsGet(
    `${baseUrl}/job/cloud-provisioner-eks/${buildNumber}/api/json`
  );

  const artifact = build.artifacts?.find(
    item => item.fileName === "tfplan.json"
  );

  if (!artifact) {
    throw new Error("Terraform plan artifact not found");
  }

  const artifactPath = artifact.relativePath
    .split("/")
    .map(encodeURIComponent)
    .join("/");

  // Download the actual Terraform JSON plan
  const response = await fetch(
    `${baseUrl}/job/cloud-provisioner-eks/${buildNumber}/artifact/${artifactPath}`,
    {
      headers: {
        Authorization: getAuthHeader()
      }
    }
  );

  if (!response.ok) {
    throw new Error(
      `Terraform plan download failed: HTTP ${response.status}`
    );
  }

  const plan = await response.json();

  const resources = (plan.resource_changes || []).map(resource => {
    const actions = resource.change?.actions || [];

    let action = "NO_CHANGE";

    if (actions.includes("delete") && actions.includes("create")) {
      action = "REPLACE";
    } else if (actions.includes("create")) {
      action = "CREATE";
    } else if (actions.includes("delete")) {
      action = "DESTROY";
    } else if (actions.includes("update")) {
      action = "UPDATE";
    } else if (actions.includes("read")) {
      action = "READ";
    }

    return {
      address: resource.address,
      type: resource.type,
      action
    };
  });

  return {
    buildNumber: Number(buildNumber),
    summary: {
      create: resources.filter(r => r.action === "CREATE").length,
      update: resources.filter(r => r.action === "UPDATE").length,
      destroy: resources.filter(r => r.action === "DESTROY").length,
      replace: resources.filter(r => r.action === "REPLACE").length,
      read: resources.filter(r => r.action === "READ").length
    },
    resources
  };
}

module.exports = {
  triggerBuild,
  getQueueStatus,
  getBuildStatus,
  getPipelineStages,
  getPipelineStages
};
