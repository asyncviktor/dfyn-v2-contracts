import { task } from "hardhat/config";
import { TaskArguments } from "hardhat/types";
import { BigNumber } from "@ethersproject/bignumber";
import { getSqrtX96FromPrice, nearestValidTick } from "../utils/math";
import { Fraction } from "fractional";
import { encodeSqrtRatioX96 } from "@uniswap/v3-sdk";

const contractDetails = require("../../contractdetail.json");

task("checkpool")
  .addParam("token0")
  .addParam("token1")
  .setAction(async function (taskArguments: TaskArguments, hre) {
    const chainId = await hre.getChainId();
    const contractDetail = contractDetails[chainId];
    let tokenA = taskArguments.token0;
    let tokenB = taskArguments.token1;
    let factoryAddress = contractDetail.factory;
    // console.log("Finding Pool");
    const factoryContract = await hre.ethers.getContractFactory("ConcentratedLiquidityPoolFactory");
    const factory = await factoryContract.attach(factoryAddress);
    const poolsCount = await factory.poolsCount(tokenA, tokenB);
    // console.log("Pool count", poolsCount.toString());
    const poolAddress = await factory.getPools(tokenA, tokenB, 0, poolsCount.toString());
    console.log("PoolAddress:", poolAddress);
  });

task("deploypool")
  .addParam("token0")
  .addParam("token1")
  .setAction(async function (taskArguments: TaskArguments, hre) {
    const chainId = await hre.getChainId();
    const contractDetail = contractDetails[chainId];
    let token0 = taskArguments.token0;
    let token1 = taskArguments.token1;

    let tokenA;
    let tokenB;

    if (token0 < token1) {
      tokenA = token0;
      tokenB = token1;
    } else {
      tokenA = token1;
      tokenB = token0;
    }

    let masterDeployerAddress = contractDetail.masterDeployer;
    let factoryAddress = contractDetail.factory;
    console.log("Deploying Pool");
    const tickSpacing = 60;
    // const TWO_POW_96 = BigNumber.from(2).pow(96);
    // const price = TWO_POW_96.mul(10);
    const price = 10;
    const desiredUpperPricefraction = new Fraction(price);

    let sqrtPrice = encodeSqrtRatioX96(desiredUpperPricefraction.numerator, desiredUpperPricefraction.denominator);
    const sqrtPriceString = sqrtPrice.toString();
    console.log(sqrtPriceString.toString());
    const deployData = await hre.ethers.utils.defaultAbiCoder.encode(
      ["address", "address", "uint160", "uint24"],
      [tokenA, tokenB, sqrtPriceString, tickSpacing]
    );
    const masterDeployerContract = await hre.ethers.getContractFactory("MasterDeployer");
    const masterDeployerInst = await masterDeployerContract.attach(masterDeployerAddress);
    let pool = await masterDeployerInst.deployPool(factoryAddress, deployData);
  });
