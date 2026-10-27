/**
 * `file-saver` 没有自带类型，也没有装 `@types/file-saver`。
 *
 * 之前只有 core.ts 用它（那个文件开了 @ts-nocheck，所以看不出来）；
 * 2026-10-23 产物下载与数据打包也开始用，vue-tsc 立刻报 TS7016。
 * 只声明实际用到的 `saveAs`。
 */
declare module 'file-saver' {
  export function saveAs(
    data: Blob | File | string,
    filename?: string,
    options?: { autoBom?: boolean },
  ): void
}
