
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
module.exports = {
  triggerBuild,
  getQueueStatus,
  getBuildStatus,
  getPipelineStages
};
