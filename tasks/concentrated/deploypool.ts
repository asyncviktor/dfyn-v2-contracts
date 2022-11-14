import { task } from "hardhat/config";
import { TaskArguments } from "hardhat/types";
import { BigNumber } from "@ethersproject/bignumber";
import { getSqrtX96FromPrice, nearestValidTick } from "../utils/math";

task("checkpool").setAction(async function (taskArguments: TaskArguments, hre) {
  let tokenA = "0xf56Ea7e215a6e82B20BDfCd929af17C3285F6543";
  let tokenB = "0x2dcf73B7542fc3aCA20eacE912333C6169b18587";
  let tokenC = "0x15a0666000019A3A9E8DbAc01592bEDb4eB277ed";
  let masterDeployerAddress = "0xA7Be975c1d97097a57DA68519D2020A14ED7c7a0";
  let factoryAddress = "0x48b23Bd660A8233C97CF9AbB3159cF1fD35cD87e";
  let poolDeployer = "0xCaEE45acDCcA13380e9895674e28668a7a97C353";
  console.log("Deploying Pool");
  const tickSpacing = 60;
  const TWO_POW_96 = BigNumber.from(2).pow(96);
  const price = TWO_POW_96.mul(10);

  const deployData = await hre.ethers.utils.defaultAbiCoder.encode(
    ["address", "address", "uint160", "uint24"],
    [tokenB, tokenA, price, tickSpacing]
  );
  // const masterDeployerContract = await hre.ethers.getContractFactory("MasterDeployer");
  // const masterDeployerInst = await masterDeployerContract.attach(masterDeployerAddress);
  // let pool = await masterDeployerInst.deployPool(factoryAddress, deployData);
  // console.log(pool)
  const cpdc = await hre.ethers.getContractFactory("ConcentratedPoolDeployer", {
    libraries: {
      SwapExcecuter: "0x6941F5EC0266d7D75172069B5F24dC175a5AE6d7",
      Validators: "0x724EA5a6e6C4814a43b258E87B2Ca5F9D3d3AcC0",
      DyDxMath: "0x2240fd3B3D687E295caE579351545eED365071d2",
      Ticks: "0x801c98f4Ef88198ac6790182f6cbeA094c9E44D4",
    },
  });
  const cpd = await cpdc.attach("0xCaEE45acDCcA13380e9895674e28668a7a97C353");
  let res = await cpd.poolInitCode();
  console.log(res);

  const helper = await hre.ethers.getContractFactory("PoolHelper");
  const ph = await helper.attach("0x1885d2BBf2221BAF71C8EA49eF5c2cba51bf0A39");
  res = await ph.computeAddress(poolDeployer, tokenC, tokenB);
  console.log(res);
  console.log("Finding Pool");
  const factoryContract = await hre.ethers.getContractFactory("ConcentratedLiquidityPoolFactory");
  const factory = await factoryContract.attach(factoryAddress);

  const poolsCount = await factory.poolsCount(tokenC, tokenB);

  console.log("Pool count", poolsCount.toString());

  const poolAddress = await factory.getPools(tokenC, tokenB, 0, poolsCount.toString());

  console.log("Pool Address", poolAddress);
});

task("deploypool").setAction(async function (taskArguments: TaskArguments, hre) {
  let tokenA = "0xf56Ea7e215a6e82B20BDfCd929af17C3285F6543";
  let tokenB = "0x2dcf73B7542fc3aCA20eacE912333C6169b18587";
  let tokenC = "0x15a0666000019A3A9E8DbAc01592bEDb4eB277ed";
  let masterDeployerAddress = "0xA7Be975c1d97097a57DA68519D2020A14ED7c7a0";
  let factoryAddress = "0x48b23Bd660A8233C97CF9AbB3159cF1fD35cD87e";
  let poolDeployer = "0xCaEE45acDCcA13380e9895674e28668a7a97C353";
  console.log("Deploying Pool");
  const tickSpacing = 60;
  const TWO_POW_96 = BigNumber.from(2).pow(96);
  const price = TWO_POW_96.mul(10);

  const deployData = await hre.ethers.utils.defaultAbiCoder.encode(
    ["address", "address", "uint160", "uint24"],
    [tokenC, tokenB, price, tickSpacing]
  );
  const masterDeployerContract = await hre.ethers.getContractFactory("MasterDeployer");
  const masterDeployerInst = await masterDeployerContract.attach(masterDeployerAddress);
  let pool = await masterDeployerInst.deployPool(factoryAddress, deployData);
});

// ----------------------Deploying Weth:----------------------
// Deployed at 0x4283058a52aE3391eD348AB21E0f8e10e2fcb475
// ----------------------Deploying vault----------------------
// vault deployed at 0x82Ef89455f6464B9A914827771B722441DC7ae96
// ----------------------Deploying MasterDeployer--------------
// MasterDeployer deployed at 0xA7Be975c1d97097a57DA68519D2020A14ED7c7a0
// ---------------------Deploying dydx-------------------------
// Dydx deployed at 0xBa70575ABfA3C469dfC12097CaC45E947C77aDaC
// ---------------------Deploying ticks------------------------
// ---------------------Deploying Swap Executer-------------------------
// Swap Excecuter deployed at 0x6941F5EC0266d7D75172069B5F24dC175a5AE6d7
// ---------------------Deploying Validators-------------------------
// Validators deployed at 0x724EA5a6e6C4814a43b258E87B2Ca5F9D3d3AcC0
// ---------------------Deploying Concentrated Pool Deployer-------
// Pool Deployer deployed at 0xCaEE45acDCcA13380e9895674e28668a7a97C353
// ----------------------Deploying concentrated Pool Manager---------
// manager deployed at 0x77d12A1947eE11adE8bFe2D04D346cf2416e530b
// ----------------------Deploying limitorder Manager---------
// limitorder manager deployed at 0x5Bb93E0397650afD92CD3Eb12f1a080fc69fECED
// ---------------------Deploying concentrated Pool Factory-------
// factory deployed at 0x48b23Bd660A8233C97CF9AbB3159cF1fD35cD87e
// ----------------------Whitelisting factory--------------------------
// ----------------------Deploying Router-------------------------------
// router deployed at  0xfBdBC0ce9d8634f43478a16C98FC2a721A1F13FE
// ----------------------Deploying TickMath-------------------------------
// tickMath deployed at  0x1042B8f20f8915619521A832eA95Bc074271c6E5
// ----------------------Whitelisting Manager Contract On Vault-------------------------------
// ----------------------Whitelisting LimitOrder Manager Contract On Vault-------------------------------
// ----------------------Whitelisting Router Contract On Vault-------------------------------
// ----------------------Deploying Concentrated Pool Helper-------------------------------
// concentratedLiquidityPoolHelper deployed at  0x2e3b4B571a66Aa7e79E7639197fb194346A58233
// -----------------------Deploying DyDxMathMock ---------------------------------
//  DyDxMathMock deployed at  0x2240fd3B3D687E295caE579351545eED365071d2
// -----------------------Deploying DfynMathMock ---------------------------------
//  DfynMathMock deployed at  0x7b021fD0e71793E156e4E046395007Fb4e18A5Cf
//  Ticks deployed at 0x801c98f4Ef88198ac6790182f6cbeA094c9E44D4
