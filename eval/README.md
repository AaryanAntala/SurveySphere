
## Run the eval

```bash
docker compose --profile gpu up -d gpu-stt     # optional: local Whisper on an NVIDIA GPU
npx --prefix server tsx eval/run.mts            # writes eval/results.md
```

Each speech-to-text provider runs once per clip and its transcripts are cached in `eval/out/`. Delete a cache file to re-run that provider. Providers with no key or no running service are listed as "Not run" in the results.
