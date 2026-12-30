/**
 * Thin AWS SDK for JavaScript v3 command adapter.
 * The Lambda entrypoint supplies the real KMSClient and command constructors;
 * tests can supply deterministic fakes without AWS credentials or resources.
 */
import type { KmsRuntimePort } from "./aws-kms-ml-dsa65-runtime-handler";

export interface AwsSdkV3KmsCommands {
  DescribeKeyCommand: new (input: { KeyId: string }) => unknown;
  GetPublicKeyCommand: new (input: { KeyId: string }) => unknown;
  SignCommand: new (input: {
    KeyId: string; Message: Uint8Array; MessageType: "RAW"; SigningAlgorithm: "ML_DSA_SHAKE_256";
  }) => unknown;
}
export interface AwsSdkV3KmsClient { send(command: unknown): Promise<unknown>; }

/** Maps ASTON's narrow port to the real AWS SDK v3 command surface. */
export function createAwsSdkV3KmsPort(
  client: AwsSdkV3KmsClient, commands: AwsSdkV3KmsCommands,
): KmsRuntimePort {
  return {
    async describeKey(input) {
      return await client.send(new commands.DescribeKeyCommand(input)) as Awaited<ReturnType<KmsRuntimePort["describeKey"]>>;
    },
    async getPublicKey(input) {
      return await client.send(new commands.GetPublicKeyCommand(input)) as Awaited<ReturnType<KmsRuntimePort["getPublicKey"]>>;
    },
    async sign(input) {
      return await client.send(new commands.SignCommand(input)) as Awaited<ReturnType<KmsRuntimePort["sign"]>>;
    },
  };
}
