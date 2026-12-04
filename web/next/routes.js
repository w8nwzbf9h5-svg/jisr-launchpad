window.WORLDS=[
['Genesis','Create a transparent economic system','Home|Reality Atlas|Launchpad|Token Configuration|How It Works|Protocol Engines','home|atlas|launch|configure|how|engines'],
['Market','Discover and understand markets','Markets|Trading|Token Overview|Check Token|Comparison|Market Regime','markets|trade|twin|check|compare|regime'],
['Reserve','Understand capital and exit mechanics','Liquidity|Reserve|Floor Price|Exit Analysis|Economic Model|Economic Plans','liquidity|reserve|floor|exit|model|plans'],
['Forensics','Follow the evidence, not the narrative','Token DNA|Contract Security|Rug Pull Risk|Developer Intelligence|Wallet Explorer|Wallet Clusters|Holders|Smart Money|Snipers|Bundlers|Insiders|Manipulation','dna|security|rug|developer|wallet|clusters|holders|smart|snipers|bundlers|insiders|manipulation'],
['Quantum','Explore uncertainty with mathematics','Quant Lab|Probability|Monte Carlo|Survival Analysis|Portfolio','quant|probability|monte|survival|portfolio'],
['Fairness','Measure distribution and inclusion','Fairness','fairness'],
['Defense','Explore adverse conditions','Protection|Panic Brake|Stress Testing|Sentinel','protection|brake|stress|sentinel'],
['Time','Reconstruct economic history','Backtesting|Historical Replay','backtest|history'],
['Oracle','Ask questions of transparent models','Oracle Workspace|Reports','oracle|reports'],
['Proof','Inspect the chain of evidence','Live Verification|Certificate|Whitepaper|Developers & API','verify|certificate|whitepaper|api'],
['Evolution','Test economic mechanisms','Genetic Research|Testnet','genetic|testnet'],
['Governance','Participate in the ecosystem','Manifesto|Community|Narrative|Influencers|Governance|Voting|LPAD & Rewards|Roadmap|Learn & Videos|Contact & Feedback','manifesto|community|narrative|influencers|governance|voting|rewards|roadmap|learn|contact']];
window.ROUTES=WORLDS.flatMap((w,wi)=>w[2].split('|').map((name,i)=>({name,id:w[3].split('|')[i],wi,world:w[0]})));
