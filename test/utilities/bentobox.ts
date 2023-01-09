import { BigNumber, utils } from "ethers";
import { keccak256 } from "@ethersproject/keccak256";
import { ecsign } from "ethereumjs-util";
import { SignerWithAddress } from "@nomiclabs/hardhat-ethers/signers";
import { Vault } from "../../types";

const VAULT_MASTER_APPROVAL_TYPEHASH = keccak256(
  utils.toUtf8Bytes(
    "SetMasterContractApproval(string warning,address user,address masterContract,bool approved,uint256 nonce)"
  )
);

function getVaultDomainSeparator(address, chainId) {
  return keccak256(
    utils.defaultAbiCoder.encode(
      ["bytes32", "bytes32", "uint256", "address"],
      [
        keccak256(utils.toUtf8Bytes("EIP712Domain(string name,uint256 chainId,address verifyingContract)")),
        keccak256(utils.toUtf8Bytes("Vault")),
        chainId,
        address,
      ]
    )
  );
}

function getVaultApprovalDigest(vault, user, masterContractAddress, approved, nonce, chainId = 1) {
  const DOMAIN_SEPARATOR = getVaultDomainSeparator(vault.address, chainId);
  const msg = utils.defaultAbiCoder.encode(
    ["bytes32", "bytes32", "address", "address", "bool", "uint256"],
    [
      VAULT_MASTER_APPROVAL_TYPEHASH,
      approved
        ? keccak256(utils.toUtf8Bytes("Give FULL access to funds in (and approved to) vault?"))
        : keccak256(utils.toUtf8Bytes("Revoke access to vault?")),
      user.address,
      masterContractAddress,
      approved,
      nonce,
    ]
  );
  const pack = utils.solidityPack(
    ["bytes1", "bytes1", "bytes32", "bytes32"],
    ["0x19", "0x01", DOMAIN_SEPARATOR, keccak256(msg)]
  );
  return keccak256(pack);
}

export function getSignedMasterContractApprovalData(
  vault: Vault,
  user: SignerWithAddress,
  privateKey: string,
  masterContractAddress: string,
  approved: boolean,
  nonce: BigNumber,
  chainId: number
) {
  const digest = getVaultApprovalDigest(vault, user, masterContractAddress, approved, nonce, chainId);
  const { v, r, s } = ecsign(Buffer.from(digest.slice(2), "hex"), Buffer.from(privateKey.replace("0x", ""), "hex"));
  return { v, r, s };
}
