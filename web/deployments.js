// Written by the deploy scripts. Maps a chain id to the LaunchpadFactory deployed there.
// "protection" lists the factories whose markets have plan 2 (protected buys).
// "noCap" lists those where a protected buy has no 2.5% wallet limit.
// "creatorRules" lists those whose creators are capped at 5%, locked 30 days, then unlock 3% a day.
// "plan3" lists those with the two-phase curve: fast to about $100M, then slow, up to about $100B.
window.JISR_DEPLOYMENTS = {
  "11155111": {
    "factory": "0x093B6A3EDE366898903df9665509B5CF990a7302",
    "faucet": true,
    "protection": [
      "0xd0fb3Fc72Bb98FeE8C1c52c94DdF0DEF6bd52f19",
      "0xB9d7b3021fe6B6ba389aFbdB01533b5c08B79AD6",
      "0xE406e3439175a4d33A18Bdb31C86b3CeE47D9981",
      "0x093B6A3EDE366898903df9665509B5CF990a7302"
    ],
    "noCap": [
      "0xd0fb3Fc72Bb98FeE8C1c52c94DdF0DEF6bd52f19",
      "0xB9d7b3021fe6B6ba389aFbdB01533b5c08B79AD6",
      "0x093B6A3EDE366898903df9665509B5CF990a7302"
    ],
    "plan3": [
      "0xd0fb3Fc72Bb98FeE8C1c52c94DdF0DEF6bd52f19"
    ],
    "extraFactories": [
      "0xB9d7b3021fe6B6ba389aFbdB01533b5c08B79AD6",
      "0xd0fb3Fc72Bb98FeE8C1c52c94DdF0DEF6bd52f19",
      "0xE406e3439175a4d33A18Bdb31C86b3CeE47D9981",
      "0x4e34BD62B8245Fa7841061eeFa010fF054FA9d06"
    ],
    "creatorRules": [
      "0x093B6A3EDE366898903df9665509B5CF990a7302"
    ]
  }
};
