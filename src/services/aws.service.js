
const {
  STSClient,
  AssumeRoleCommand,
  GetCallerIdentityCommand
} = require("@aws-sdk/client-sts");

const {
  EC2Client,
  DescribeRegionsCommand,
  DescribeVpcsCommand,
  DescribeSubnetsCommand
} = require("@aws-sdk/client-ec2");

const stsClient = new STSClient({
  region: "ap-south-1"
});

async function assumeRole(roleArn, externalId) {
  const command = new AssumeRoleCommand({
    RoleArn: roleArn,
    RoleSessionName: "CloudProvisionerSession",
    ExternalId: externalId,
    DurationSeconds: 3600
  });

  const response = await stsClient.send(command);
  return response.Credentials;
}

function getTemporaryCredentials(credentials) {
  return {
    accessKeyId: credentials.AccessKeyId,
    secretAccessKey: credentials.SecretAccessKey,
    sessionToken: credentials.SessionToken
  };
}

async function verifyAwsAccount(roleArn, externalId) {
  const credentials = await assumeRole(roleArn, externalId);

  const assumedStsClient = new STSClient({
    region: "ap-south-1",
    credentials: getTemporaryCredentials(credentials)
  });

  const identity = await assumedStsClient.send(
    new GetCallerIdentityCommand({})
  );

  return {
    accountId: identity.Account,
    arn: identity.Arn
  };
}

async function getAwsRegions(roleArn, externalId) {
  const credentials = await assumeRole(roleArn, externalId);

  const ec2Client = new EC2Client({
    region: "ap-south-1",
    credentials: getTemporaryCredentials(credentials)
  });

  const response = await ec2Client.send(
    new DescribeRegionsCommand({
      AllRegions: false
    })
  );

  return (response.Regions || []).map((region) => ({
    regionName: region.RegionName,
    endpoint: region.Endpoint
  }));
}

async function getAwsVpcs(roleArn, externalId, region) {
  const credentials = await assumeRole(roleArn, externalId);

  const ec2Client = new EC2Client({
    region,
    credentials: getTemporaryCredentials(credentials)
  });

  const response = await ec2Client.send(
    new DescribeVpcsCommand({})
  );

  return (response.Vpcs || []).map((vpc) => ({
    vpcId: vpc.VpcId,
    cidrBlock: vpc.CidrBlock,
    state: vpc.State,
    isDefault: vpc.IsDefault
  }));
}

async function getAwsSubnets(roleArn, externalId, region, vpcId) {
  const credentials = await assumeRole(roleArn, externalId);

  const ec2Client = new EC2Client({
    region,
    credentials: getTemporaryCredentials(credentials)
  });

  const response = await ec2Client.send(
    new DescribeSubnetsCommand({
      Filters: [
        {
          Name: "vpc-id",
          Values: [vpcId]
        }
      ]
    })
  );

  return (response.Subnets || []).map((subnet) => ({
    subnetId: subnet.SubnetId,
    vpcId: subnet.VpcId,
    cidrBlock: subnet.CidrBlock,
    availabilityZone: subnet.AvailabilityZone,
    state: subnet.State,
    availableIpAddressCount: subnet.AvailableIpAddressCount
  }));
}

module.exports = {
  assumeRole,
  verifyAwsAccount,
  getAwsRegions,
  getAwsVpcs,
  getAwsSubnets
};

