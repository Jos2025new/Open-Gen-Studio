# Temporary RAW uploads

Run `ogs upload ./photo.dng` against the local sandbox bridge. It returns an opaque `upload_id`, SHA-256, byte count and expiration. Pass the ID to `designer.develop.import_raw` as `args.upload_id` with an optional `format`; supply either `upload_id` or `base64`, not both. Import is still a write command requiring approval in the linked tab.

Uploads are limited to 256 MiB each and 512 MiB total, expire after 15 minutes, and are evicted least-recently-used (LRU) when needed. One upload is accepted at a time. They are stored in `.sandbox/uploads`, are cleared on bridge shutdown and startup, and cannot be fetched by pathname. Only the currently linked sandbox tab can retrieve an ID; uploading requires the sandbox bearer token. These limits are independent of the existing 256 KiB JSON request limit.
