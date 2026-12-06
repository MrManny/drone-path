# drone-path-archive

Build a searchable library of local DJI recordings in a SQLite database. Discover
recordings, group clips into flights, filter by tag, search by location or camera
direction, and export a combined HTML map or track file.

## Install

Requires Node.js 24 or later.

```sh
npm install drone-path-archive
```

## Query an indexed archive

Given an existing `archive.sqlite` database (for example, one populated by
[`drone-path archive scan`](https://github.com/MrManny/drone-path/blob/main/docs/user/cli.md#scan-a-recording-library)),
list clips tagged `Golden hour`:

```js
import { listArchive } from 'drone-path-archive/query';

const clips = listArchive('./archive.sqlite', { tags: ['Golden hour'] });
console.log(clips.map((clip) => clip.path));
```

## TypeScript

Each module ships TypeScript declarations.

Install `@types/node` for your Node.js major version. In TypeScript 6, list
`node` in `compilerOptions.types` to load the Node declarations.

```json
{
  "compilerOptions": {
    "module": "NodeNext",
    "types": ["node"]
  }
}
```

## Learn more

Use the [`drone-path` CLI](https://www.npmjs.com/package/drone-path) to scan and
search recordings without writing code. See the
[Archive guide](https://github.com/MrManny/drone-path/blob/main/docs/user/archive.md)
for indexing, search, and export options.
