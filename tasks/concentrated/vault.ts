import { task } from "hardhat/config";
import { TaskArguments } from "hardhat/types";
import { BigNumber } from "@ethersproject/bignumber";
import { encodeSqrtRatioX96 } from "@uniswap/v3-sdk";
import { Fraction } from "fractional";
import {
  getSqrtX96FromPrice,
  nearestValidTick,
  findLowerValidTick,
  findUpperValidTick,
  oldTickFinder,
  getBigNumber,
} from "../utils/math";

const contractDetails = require("../../contractdetail.json");

task("approvetoken")
  .addParam("token")
  .addParam("tokenamount")
  .addParam("spender")
  .setAction(async function (taskArguments: TaskArguments, hre) {
    let token = taskArguments.token;
    let tokenAmount = getBigNumber(taskArguments.tokenamount);
    let spender = taskArguments.spender;
    const tokenContract = await hre.ethers.getContractFactory("ERC20Mock");
    const tokenInst = await tokenContract.attach(token);
    await tokenInst.approve(spender, tokenAmount);
  });

task("approvevault")
  .addParam("owner")
  .addParam("spender")
  .setAction(async function (taskArguments: TaskArguments, hre) {
    const chainId = await hre.getChainId();
    const contractDetail = contractDetails[chainId];
    let owner = taskArguments.owner;
    let vault = contractDetail.vault;
    let spender = taskArguments.spender;
    const vaultContract = await hre.ethers.getContractFactory("Vault");
    const vaultInst = await vaultContract.attach(vault);
    await vaultInst.setMasterContractApproval(
      owner,
      spender,
      true,
      "0",
      "0x0000000000000000000000000000000000000000000000000000000000000000",
      "0x0000000000000000000000000000000000000000000000000000000000000000"
    );
  });

task("depositvault")
  .addParam("token")
  .addParam("from")
  .addParam("to")
  .addParam("amount")
  .setAction(async function (taskArguments: TaskArguments, hre) {
    const chainId = await hre.getChainId();
    const contractDetail = contractDetails[chainId];
    let token = taskArguments.token;
    let from = taskArguments.from;
    let to = taskArguments.to;
    let amount = getBigNumber(taskArguments.amount);
    let vaultAddress = contractDetail.vault;
    const vaultContract = await hre.ethers.getContractFactory("Vault");
    const vault = await vaultContract.attach(vaultAddress);

    await vault.deposit(token, from, to, amount, 0);
  });

task("getbalance")
  .addParam("token")
  .addParam("from")
  .setAction(async function (taskArguments: TaskArguments, hre) {
    const chainId = await hre.getChainId();
    const contractDetail = contractDetails[chainId];
    let token = taskArguments.token;
    let from = taskArguments.from;
    // let to = taskArguments.to;
    // let amount = getBigNumber(taskArguments.amount) ;
    let vaultAddress = contractDetail.vault;
    const vaultContract = await hre.ethers.getContractFactory("Vault");
    const vault = await vaultContract.attach(vaultAddress);

    const bal = await vault.balanceOf(token, from);

    console.log(bal.toString());
  });

task("vaultbalance")
  .addParam("token")
  .addParam("from")
  .addParam("to")
  .addParam("amount")
  .setAction(async function (taskArguments: TaskArguments, hre) {
    const chainId = await hre.getChainId();
    const contractDetail = contractDetails[chainId];
    let token = taskArguments.token;
    let from = taskArguments.from;
    let to = taskArguments.to;
    let amount = getBigNumber(taskArguments.amount);
    let vaultAddress = contractDetail.vault;
    const vaultContract = await hre.ethers.getContractFactory("Vault");
    const vault = await vaultContract.attach(vaultAddress);

    await vault.deposit(token, from, to, amount, 0);
  });
