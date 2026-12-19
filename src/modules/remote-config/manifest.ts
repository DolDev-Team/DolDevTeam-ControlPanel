import { fieldsDocument } from '../types'
import type { ModuleManifest } from '../types'

/** Settings nearly every app needs. An app ignores the ones it has no use for */
export const systemConfig = fieldsDocument({
  key: 'system',
  label: 'Cấu hình hệ thống',
  fields: [
    {
      key: 'apiBaseUrl',
      label: 'Địa chỉ API',
      help: 'Đổi được máy chủ mà app gọi tới, không cần phát hành bản mới.',
      type: 'url',
      placeholder: 'https://api.example.com',
    },
    {
      key: 'requestTimeoutMs',
      label: 'Thời gian chờ mỗi yêu cầu',
      help: 'Quá thời gian này app coi như mất kết nối.',
      type: 'integer',
      min: 1000,
      max: 120_000,
      unit: 'ms',
    },
    {
      key: 'configRefreshSeconds',
      label: 'Chu kỳ kiểm tra cấu hình mới',
      help: 'Càng ngắn thì thay đổi tới app càng nhanh, và app gọi mạng càng nhiều.',
      type: 'integer',
      min: 30,
      max: 86_400,
      unit: 'giây',
    },
    {
      key: 'cacheTtlSeconds',
      label: 'Thời gian giữ dữ liệu đệm',
      type: 'integer',
      min: 0,
      max: 2_592_000,
      unit: 'giây',
    },
    {
      key: 'uploadMaxMb',
      label: 'Giới hạn tệp tải lên',
      type: 'integer',
      min: 1,
      max: 10_240,
      unit: 'MB',
    },
    {
      key: 'logLevel',
      label: 'Mức ghi log',
      help: 'Debug ghi rất nhiều, chỉ nên bật khi đang tìm lỗi.',
      type: 'select',
      options: [
        { value: 'error', label: 'Chỉ lỗi' },
        { value: 'warn', label: 'Lỗi và cảnh báo' },
        { value: 'info', label: 'Thông tin' },
        { value: 'debug', label: 'Debug' },
      ],
    },
  ],
})

export const remoteConfig: ModuleManifest = {
  id: 'remote-config',
  name: 'Cấu hình từ xa',
  description: 'Đổi cách app hoạt động mà không cần phát hành bản mới.',
  icon: 'sliders',
  actions: ['read', 'write', 'publish'],
  documents: [systemConfig],
}
