/* File System Access API 在 TS 5.5 的 lib.dom 里只有半套：
   FileSystemHandle / FileSystemDirectoryHandle 有了，但选目录、权限查询、目录遍历
   仍是实验特性，没进标准库。这里只补本项目用到的那几个成员。 */

export {}

declare global {
  interface FileSystemHandlePermissionDescriptor {
    mode?: 'read' | 'readwrite'
  }

  interface FileSystemHandle {
    queryPermission?(descriptor?: FileSystemHandlePermissionDescriptor): Promise<PermissionState>
    requestPermission?(descriptor?: FileSystemHandlePermissionDescriptor): Promise<PermissionState>
  }

  interface FileSystemDirectoryHandle {
    values?(): AsyncIterableIterator<FileSystemHandle>
  }

  interface Window {
    showDirectoryPicker?(options?: {
      id?: string
      mode?: 'read' | 'readwrite'
      startIn?: string
    }): Promise<FileSystemDirectoryHandle>
  }
}
