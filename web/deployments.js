// Written by the deploy scripts. Maps a chain id to the LaunchpadFactory deployed there.
// "protection" lists the factories whose markets have plan 2 (protected buys).
// "noCap" lists those where a protected buy has no 2.5% wallet limit.
// "plan3" lists those with the two-phase curve: fast to about $100M, then slow, up to about $100B.
window.JISR_DEPLOYMENTS = {
  "11155111": {
    "factory": "0xB9d7b3021fe6B6ba389aFbdB01533b5c08B79AD6",
    "faucet": true,
    "protection": [
      "0xd0fb3Fc72Bb98FeE8C1c52c94DdF0DEF6bd52f19",
      "0xB9d7b3021fe6B6ba389aFbdB01533b5c08B79AD6",
      "0xE406e3439175a4d33A18Bdb31C86b3CeE47D9981"
    ],
    "noCap": [
      "0xd0fb3Fc72Bb98FeE8C1c52c94DdF0DEF6bd52f19",
      "0xB9d7b3021fe6B6ba389aFbdB01533b5c08B79AD6"
    ],
    "plan3": [
      "0xd0fb3Fc72Bb98FeE8C1c52c94DdF0DEF6bd52f19"
    ],
    "extraFactories": [
      "0xd0fb3Fc72Bb98FeE8C1c52c94DdF0DEF6bd52f19",
      "0xE406e3439175a4d33A18Bdb31C86b3CeE47D9981",
      "0x4e34BD62B8245Fa7841061eeFa010fF054FA9d06"
    ]
  }
};
