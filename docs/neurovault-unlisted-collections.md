# Unlisted NeuroVault collections for unlisted meta-analyses

Status 2026-12-10: built in Compose, off by default. It needs a fix in NeuroVault first (below).

## What existed

- A project or meta-analysis with `public: false` is unlisted: left out of lists, readable by id.
- Its Neurostore meta study is private too (`create_or_update_neurostore_study`).
- Its maps were not. Every result upload made a public NeuroVault collection, indexed and under CC0.
- `GET /api/meta-analysis-results`, `/api/neurovault-collections` and `/api/neurovault-files` listed every record to anyone, those of unlisted meta-analyses included.

## What changes

With `NEUROVAULT_UNLISTED_COLLECTIONS=true` in `compose/.env`:

- **The collection.** A result of an unlisted meta-analysis gets a NeuroVault collection made with `private: true`. NeuroVault keeps it out of its index and serves it only at a private token: `/collections/<token>/`.
- **What Compose keeps.** `neurovault_collections.private` and `.private_token` (migration `b7c4e2a9d1f3`). The token is read from the `url` NeuroVault returns, since its API never returns `private_token`.
- **Uploads** go to `/api/collections/<token>/images/`. NeuroVault refuses the numeric id of a private collection, even from its owner.
- **Links.** `neurovault_collection.url` is `/api/collections/<token>`, and each file's `url` is `/api/images/<token>-<image id>`, which is what NeuroVault's image endpoint takes for a private collection. The frontend follows both as it does today. `neurovault_collection.private` says which kind it is.
- **Lists.** The three lists above leave out records of meta-analyses the caller would not be listed, with or without the setting. Reading one by id is unchanged.

A meta-analysis takes `public` from its project when it is created, and the collection follows the meta-analysis.

## The NeuroVault fix this waits for

NeuroVault (master, read 2026-12-10) can't serve a private collection made through its API:

- `CollectionViewSet.perform_create` saves the collection with no token.
- The response's `url` calls `Collection.get_absolute_url`, which then sets `private_token = str(uuid.uuid4())[:8]`: eight lowercase hex characters.
- `get_collection` (statmaps/views.py) and the image endpoint treat only `^[A-Z]{8}$` as a token. Anything else is looked up as a primary key, so the link fails.
- The web form is unaffected: it calls `generate_url_token()`, which gives eight capitals.

The fix is for `Collection.save()` (or `get_absolute_url`) to use `generate_url_token()`. Until NeuroVault runs it, leave the setting off. If it is turned on early, an upload for an unlisted meta-analysis fails with 502 and a message, after making one unusable collection; public meta-analyses are unaffected.

This is from reading NeuroVault's source. It has not been run against neurovault.org.

## Not handled

- **Making a meta-analysis public later.** Publishing the project, or the meta-analysis, queues `neurovault.publish_collection`, which sends `PATCH /api/my_collections/<id>/ {"private": false}`. That is the only call NeuroVault accepts. `/api/collections/<token or id>/` answers 404 for a private collection. A test on a local NeuroVault, on master and with the token fix, showed that afterwards the id links open the collection, its images and its files. With the fix, the token links open them too.
- **Making one unlisted later.** Its collection stays public: it has been indexed and released under CC0.
- **The OpenAPI spec** (`neurosynth_compose/openapi`) doesn't list `neurovault_collection.private` yet.
