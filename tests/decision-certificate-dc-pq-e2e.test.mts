import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { issueRegisterAndVerifyDurableDcPq } from "../src/provenance/decision-certificate-dc-pq-e2e.ts";
import type { DurableMlDsa65Signer } from "../src/crypto/ml-dsa65-signer-contract.ts";
import type { DecisionCertificateTrustResolver } from "../src/provenance/decision-certificate-verifier.ts";

if (!globalThis.crypto) Object.defineProperty(globalThis, "crypto", { value: webcrypto });
function len(n: number): number[] { if(n<128)return[n];const a:number[]=[];while(n){a.unshift(n&255);n>>>=8;}return[128|a.length,...a];}
function tlv(tag:number,body:number[]):number[]{return[tag,...len(body.length),...body];}
const oid=tlv(0x06,[0x60,0x86,0x48,0x01,0x65,0x03,0x04,0x03,0x12]);
const spki=new Uint8Array(tlv(0x30,[...tlv(0x30,oid),...tlv(0x03,[0,...new Array(1952).fill(0x5a)])]));
const b64=(v:Uint8Array)=>btoa(String.fromCharCode(...v));
async function sha(v:Uint8Array){return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",v)),x=>x.toString(16).padStart(2,"0")).join("");}
const descriptor={
 profile_id:"aston.sig.ml-dsa-65.v1",algorithm:"ML-DSA-65",key_spec:"ML_DSA_65",
 signing_algorithm:"ML_DSA_SHAKE_256",message_type:"RAW",issuer_id:"issuer-alpha",key_id:"key-001",
 provider_key_ref:"arn:aws:kms:sa-east-1:123456789012:key/12345678-1234-1234-1234-123456789012",
 public_key_spki_der_b64:b64(spki),public_key_fingerprint_sha256:await sha(spki),
};
const signer:DurableMlDsa65Signer={descriptor,async signRaw(){return new Uint8Array(3309).fill(7);}};
const fields:any={
 decision_id:"decision-1",question:"Can action proceed?",outcome:"approved",evidence_hashes:["a".repeat(64)],
 policy_version:"policy-1",ontology_version:"ontology-1",model:"test",input_hash:"b".repeat(64),
 context_hash:"c".repeat(64),tenant:"tenant-alpha",actor:"operator-alpha",
 issued_at:Date.parse("2026-12-30T12:00:00.000Z"),replay_key:"replay-1",
};
const identity={tenant_id:"tenant-alpha",issuer_id:"issuer-alpha",key_id:"key-001"};
const resolver={} as DecisionCertificateTrustResolver;

test("E2E orchestration sends only validated public registration to authenticated gateway",async()=>{
 let received:any;
 await assert.rejects(issueRegisterAndVerifyDurableDcPq(
  signer,fields,identity,
  {async registerAndActivate(value){received=value;throw new Error("approval_required");}},
  resolver,
 ),/approval_required/);
 assert.equal(received.algorithm,"ML-DSA-65");
 assert.equal(received.tenant_id,"tenant-alpha");
 assert.equal(received.issuer_id,"issuer-alpha");
 assert.equal(received.key_id,"key-001");
 assert.equal(received.public_key_spki_der_b64,descriptor.public_key_spki_der_b64);
 assert.equal("private_key" in received,false);
});

test("E2E orchestration rejects registry receipt identity or fingerprint substitution",async()=>{
 await assert.rejects(issueRegisterAndVerifyDurableDcPq(
  signer,fields,identity,
  {async registerAndActivate(){return{
   status:"active",tenant_id:"tenant-beta",issuer_id:"issuer-alpha",key_id:"key-001",
   fingerprint_sha256:descriptor.public_key_fingerprint_sha256,
  };}},
  resolver,
 ),/mldsa65_registry_activation_receipt_mismatch/);
});
