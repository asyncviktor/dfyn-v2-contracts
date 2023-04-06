import { BigNumber } from "@ethersproject/bignumber";
import { ContractFactory } from "@ethersproject/contracts";
import { SignerWithAddress } from "@nomiclabs/hardhat-ethers/dist/src/signer-with-address";
import { ethers } from "hardhat";
import { getBigNumber, getFactories, randBetween, sortTokens } from "../utilities";
import {
  Vault,
  ConcentratedLiquidityPool,
  ConcentratedLiquidityPoolFactory,
  ConcentratedLiquidityPoolHelper,
  ConcentratedLiquidityPoolManager,
  LimitOrderManager,
  ConcentratedPoolDeployer,
  DyDxMath,
  MasterDeployer,
  TickMathMock,
  ERC20Mock,
  DfynRouterV2,
  DfynMathMock,
  DyDxMathMock,
  PoolHelper,
  QuoterV2,
  Farm,
  FlashLoan,
  PoolTrader,
} from "../../types";
import { WETH9_ADDRESS } from "@sushiswap/core-sdk";

export const TWO_POW_96 = BigNumber.from(2).pow(96);

export class Dfyn {
  private static _instance: Dfyn;
  private initialising!: Promise<Dfyn>;

  private tokenSupply = getBigNumber(10000000);

  public accounts!: SignerWithAddress[];
  public tokens!: ERC20Mock[];
  public extraToken!: ERC20Mock;
  public tokenMap: [{ string: ERC20Mock }] = {} as [{ string: ERC20Mock }];
  public vault!: Vault;
  public masterDeployer!: MasterDeployer;
  public router!: DfynRouterV2;
  public concentratedPoolManager!: ConcentratedLiquidityPoolManager;
  public limitOrderManager!: LimitOrderManager;
  public concentratedPoolDeployer!: ConcentratedPoolDeployer;
  public concentratedPoolFactory!: ConcentratedLiquidityPoolFactory;
  public concentratedPoolHelper!: ConcentratedLiquidityPoolHelper;
  public concentratedPools!: ConcentratedLiquidityPool[];
  public concentratedPoolsNew!: ConcentratedLiquidityPool[];
  public tickMath!: TickMathMock;
  public dyDxMath!: DyDxMath;
  public dfynMathUI!: DfynMathMock;
  public dydxMathUI!: DyDxMathMock;
  public poolHelper!: PoolHelper;
  public quoter!: QuoterV2;
  public farm!: Farm;
  public flashLoan!: FlashLoan;
  public poolTrader!: PoolTrader;

  public static get Instance() {
    return this._instance || (this._instance = new this());
  }

  public async init() {
    this.accounts = await ethers.getSigners();

    const [
      ERC20,
      Vault,
      Deployer,
      // DfynRouterV2,
      ConcentratedPoolManager,
      LimitOrderManager,
      ConcentratedPoolHelper,
      TickMath,
      TickMathM,
      TickLibrary,
      DyDxMath,
      dfynMathUI,
      DyDxMathUI,
      Validators,
      PoolHelper,
      FeeHandler,
      Farm,
      FlashLoan,
      PoolTrader,
    ] = await Promise.all(
      getFactories([
        "ERC20Mock",
        "Vault",
        "MasterDeployer",
        // "DfynRouterV2",
        "ConcentratedLiquidityPoolManager",
        "LimitOrderManager",
        "ConcentratedLiquidityPoolHelper",
        "TickMathMock",
        "TickMath",
        "Ticks",
        "DyDxMath",
        "DfynMathMock",
        "DyDxMathMock",
        "Validators",
        "PoolHelper",
        "FeeHandler",
        "Farm",
        "FlashLoan",
        "PoolTrader",
      ])
    );

    const tickLibrary = await TickLibrary.deploy();
    const poolHelper = await PoolHelper.deploy();
    const dydxLibrary = await DyDxMath.deploy();
    const tm = await TickMathM.deploy();
    const feeHandler = await FeeHandler.deploy();
    const clpLibs1 = {};
    const clpLibs2 = {};
    clpLibs1["Ticks"] = tickLibrary.address;
    clpLibs2["PoolHelper"] = poolHelper.address;
    const SwapExcecuter = await ethers.getContractFactory("SwapExcecuter");
    const Quoter = await ethers.getContractFactory("QuoterV2", {
      libraries: clpLibs2,
    });

    const DfynRouterV2 = await ethers.getContractFactory("DfynRouterV2", {
      libraries: clpLibs2,
    });

    const swapExcecuter = await SwapExcecuter.deploy();
    const validators = await Validators.deploy();
    const clpLibs = {};
    clpLibs["Ticks"] = tickLibrary.address;
    clpLibs["DyDxMath"] = dydxLibrary.address;
    clpLibs["SwapExcecuter"] = swapExcecuter.address;
    clpLibs["Validators"] = validators.address;
    clpLibs["FeeHandler"] = feeHandler.address;
    clpLibs["TickMath"] = tm.address;
    const ConcentratedPoolFactory = await ethers.getContractFactory("ConcentratedLiquidityPoolFactory");
    const ConcentratedLiquidityPool = await ethers.getContractFactory("ConcentratedLiquidityPool", {
      libraries: clpLibs,
    });
    const ConcentratedPoolDeployer = await ethers.getContractFactory("ConcentratedPoolDeployer", {
      libraries: clpLibs,
    });

    await this.deployTokens(ERC20);
    await this.deployVault(Vault);
    await this.deployDfynPeriphery(Deployer, ConcentratedPoolDeployer, DfynRouterV2);
    await this.deployConcentratedPeriphery(
      ConcentratedPoolManager,
      LimitOrderManager,
      // ConcentratedPoolDeployer,
      ConcentratedPoolFactory,
      ConcentratedPoolHelper,
      TickMath,
      dfynMathUI,
      DyDxMathUI,
      Quoter,
      Farm,
      FlashLoan,
      PoolTrader
    );
    await this.prepareVault();
    await this.addFactoriesToWhitelist();
    await this.deployConcentratedCore(ConcentratedLiquidityPool);
    return this;
  }

  public async getTokenBalance(tokens: string[], address: string, native: boolean) {
    const promises: Promise<BigNumber>[] = [];
    for (let token of tokens) {
      if (native) {
        promises.push(this.tokenMap[token].balanceOf(address));
      } else {
        promises.push(this.vault.balanceOf(token, address));
      }
    }
    return Promise.all(promises);
  }

  private async deployConcentratedCore(CLP: ContractFactory) {
    const [token0, token1] = sortTokens(this.tokens);
    const concentratedPools: ConcentratedLiquidityPool[] = [];
    const concentratedPoolsNew: ConcentratedLiquidityPool[] = [];
    const prices: BigNumber[] = [];

    // random price feed
    // prices."push(BigNumber.from(2).pow(96).mul(randBetween(1, 10000000)).div(randBetween(1, 10000000)));

    // stable price feed
    prices.push(TWO_POW_96);

    // low price feed
    prices.push(TWO_POW_96.div(16));

    // high price feed
    prices.push(TWO_POW_96.mul(16));

    const fees = [0];

    function data(token0, token1, price) {
      return ethers.utils.defaultAbiCoder.encode(["address", "address", "uint160"], [token0, token1, price]);
    }

    for (let j = 0; j < fees.length; j++) {
      await this.masterDeployer.deployPool(
        this.concentratedPoolFactory.address,
        data(token0.address, token1.address, prices[0])
      );
    }

    const poolAddresses = await this.concentratedPoolFactory.getPools(token0.address, token1.address);

    for (let poolAddress of poolAddresses) {
      concentratedPools.push((await CLP.attach(poolAddress)) as ConcentratedLiquidityPool);
    }
    this.concentratedPools = concentratedPools;

    for (let j = 0; j < fees.length; j++) {
      let sortedTokens = sortTokens([this.extraToken, token1]);
      await this.masterDeployer.deployPool(
        this.concentratedPoolFactory.address,
        data(sortedTokens[0].address, sortedTokens[1].address, prices[j])
      );
    }

    let newPoolAddresses = await this.concentratedPoolFactory.getPools(this.extraToken.address, token1.address);

    newPoolAddresses = [...poolAddresses, ...newPoolAddresses];

    for (let poolAddress of newPoolAddresses) {
      concentratedPoolsNew.push((await CLP.attach(poolAddress)) as ConcentratedLiquidityPool);
    }
    this.concentratedPoolsNew = concentratedPoolsNew;
  }

  private async deployTokens(ERC20: ContractFactory) {
    this.tokens = await Promise.all([
      ERC20.deploy("TokenA", "TOK", this.tokenSupply),
      ERC20.deploy("TokenB", "TOK", this.tokenSupply),
    ] as Promise<ERC20Mock>[]);
    this.extraToken = (await ERC20.deploy("TokenC", "TOK", this.tokenSupply)) as ERC20Mock;
    this.tokenMap[this.tokens[0].address] = this.tokens[0];
    this.tokenMap[this.tokens[1].address] = this.tokens[1];
    this.tokens = sortTokens(this.tokens);
  }

  private async deployVault(Vault: ContractFactory) {
    this.vault = (await Vault.deploy(this.tokens[0].address, this.accounts[0].address)) as Vault;
  }

  private async deployDfynPeriphery(
    Deployer: ContractFactory,
    ConcentratedPoolDeployer: ContractFactory,
    DfynRouter: ContractFactory
  ) {
    this.masterDeployer = (await Deployer.deploy(
      0,
      // 0,
      this.accounts[1].address,
      this.vault.address,
      // randBetween(1, 9999)
      1000
    )) as MasterDeployer;
    this.masterDeployer.setDfynFee(5, false);
    this.concentratedPoolDeployer = (await ConcentratedPoolDeployer.deploy()) as ConcentratedPoolDeployer;
    console.log("POOL INIT CODE HASH", await this.concentratedPoolDeployer.poolInitCode());
    this.router = (await DfynRouter.deploy(
      this.vault.address,
      this.masterDeployer.address,
      this.concentratedPoolDeployer.address,
      this.tokens[0].address
    )) as DfynRouterV2;
  }

  private async deployConcentratedPeriphery(
    ConcentratedPoolManager: ContractFactory,
    LimitOrderManager: ContractFactory,
    // ConcentratedPoolDeployer: ContractFactory,
    ConcentratedPoolFactory: ContractFactory,
    ConcentratedPoolHelper: ContractFactory,
    TickMath: ContractFactory,
    dfynMathUI: ContractFactory,
    dydxMathUI: ContractFactory,
    quoter: ContractFactory,
    farm: ContractFactory,
    flashLoan: ContractFactory,
    poolTrader: ContractFactory
  ) {
    this.concentratedPoolManager = (await ConcentratedPoolManager.deploy(
      this.masterDeployer.address,
      this.tokens[0].address
    )) as ConcentratedLiquidityPoolManager;
    this.limitOrderManager = (await LimitOrderManager.deploy(
      this.masterDeployer.address,
      this.tokens[0].address
    )) as LimitOrderManager;
    // this.concentratedPoolDeployer = (await ConcentratedPoolDeployer.deploy()) as ConcentratedPoolDeployer;
    this.concentratedPoolFactory = (await ConcentratedPoolFactory.deploy(
      this.masterDeployer.address,
      this.limitOrderManager.address,
      this.concentratedPoolDeployer.address
    )) as ConcentratedLiquidityPoolFactory;
    // for testing
    this.concentratedPoolHelper = (await ConcentratedPoolHelper.deploy()) as ConcentratedLiquidityPoolHelper;
    this.tickMath = (await TickMath.deploy()) as TickMathMock;
    this.dfynMathUI = (await dfynMathUI.deploy()) as DfynMathMock;
    this.dydxMathUI = (await dydxMathUI.deploy()) as DyDxMathMock;
    this.quoter = (await quoter.deploy(
      this.concentratedPoolDeployer.address,
      this.tokens[0].address,
      this.vault.address
    )) as QuoterV2;
    this.farm = (await farm.deploy(this.concentratedPoolManager.address)) as Farm;
    this.flashLoan = (await flashLoan.deploy(this.vault.address)) as FlashLoan;
    this.poolTrader = (await poolTrader.deploy()) as PoolTrader;
  }

  private async addFactoriesToWhitelist() {
    await Promise.all([this.masterDeployer.addToWhitelist(this.concentratedPoolFactory.address)]);
  }

  private async prepareVault() {
    await Promise.all([
      this.tokens[0].approve(this.vault.address, this.tokenSupply),
      this.tokens[1].approve(this.vault.address, this.tokenSupply),
      this.extraToken.approve(this.vault.address, this.tokenSupply),
    ]);
    await Promise.all([
      this.vault.deposit(
        this.tokens[0].address,
        this.accounts[0].address,
        this.accounts[0].address,
        this.tokenSupply.div(2),
        0
      ),
      this.vault.deposit(
        this.tokens[1].address,
        this.accounts[0].address,
        this.accounts[0].address,
        this.tokenSupply.div(2),
        0
      ),
      this.vault.deposit(
        this.extraToken.address,
        this.accounts[0].address,
        this.accounts[0].address,
        this.tokenSupply.div(2),
        0
      ),
    ]);
    await this.vault.whitelistMasterContract(this.router.address, true);
    await this.vault.whitelistMasterContract(this.concentratedPoolManager.address, true);
    await this.vault.whitelistMasterContract(this.limitOrderManager.address, true);
    await this.vault.whitelistMasterContract(this.farm.address, true);

    await this.vaultApproval(this.accounts[0].address, this.router.address);
    await this.vaultApproval(this.accounts[0].address, this.concentratedPoolManager.address);
    await this.vaultApproval(this.accounts[0].address, this.limitOrderManager.address);
    await this.vaultApproval(this.accounts[0].address, this.farm.address);
  }

  private vaultApproval(from, to) {
    return this.vault.setMasterContractApproval(
      from,
      to,
      true,
      "0",
      "0x0000000000000000000000000000000000000000000000000000000000000000",
      "0x0000000000000000000000000000000000000000000000000000000000000000"
    );
  }
}
