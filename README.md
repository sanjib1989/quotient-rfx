# Quotient

Draft an RFx with an AI co-pilot, read whatever vendors send back (Excel, PDF, Word, a phone photo, a one-line email), level every price to the same unit, currency and basis, then ask questions in plain language, all the way to a defensible award.

**Live demo:** https://quotient-rfx.vercel.app · **How it works:** https://quotient-rfx.vercel.app/about.html

The one design rule: the model reads and reasons, code does the arithmetic. Every price can be traced back to the vendor's own words, and every number the analyst shows comes from a deterministic tool.

All companies, people and prices in the demo are fictional.

## Repo layout

- [`app/`](app): the web app (static front end + three Vercel functions calling Claude). See [app/README.md](app/README.md) to run or deploy it.
- [`build-data/`](build-data): generators for the fictional RFx and the five vendor files, the hidden ground truth, the extraction scorer, and the recorded extraction runs.

## Measured on the demo set

142 of 147 priced values read exactly as written, including the stained and handwritten cells on the photo. The five misses are one real ambiguity in the email, and all five were flagged for review. About 40 seconds and $0.10 to read a vendor; $0.03 to $0.07 per analyst question (Claude Sonnet 5.5).

Built by Sanjib Deka.
