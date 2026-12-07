// 后台任务中心词条（阶段二 B-6），五语言。
export const TASKCENTER_MESSAGES = {
  'zh-CN': {
    taskCenter: {
      title: '任务中心', open: '打开任务中心', empty: '暂无后台任务',
      active: '进行中', queued: '排队中', done: '已完成', error: '失败', cancelled: '已取消',
      sessionOnly: '任务仅本次会话有效，刷新页面即清空；文件不出本机。',
      cancel: '取消', retry: '重试', remove: '移除', download: '下载', clearDone: '清空已完成',
      addToQueue: '加入队列', queuedToast: '已加入队列，可继续处理其它任务',
      progress: '进度', file: '文件', files: '个文件',
    },
  },
  en: {
    taskCenter: {
      title: 'Task Center', open: 'Open task center', empty: 'No background tasks',
      active: 'Running', queued: 'Queued', done: 'Done', error: 'Failed', cancelled: 'Cancelled',
      sessionOnly: 'Tasks last only this session and clear on refresh; files never leave your device.',
      cancel: 'Cancel', retry: 'Retry', remove: 'Remove', download: 'Download', clearDone: 'Clear finished',
      addToQueue: 'Add to queue', queuedToast: 'Queued — you can keep working on other tasks',
      progress: 'Progress', file: 'file', files: 'files',
    },
  },
  'ja-JP': {
    taskCenter: {
      title: 'タスクセンター', open: 'タスクセンターを開く', empty: 'バックグラウンドタスクはありません',
      active: '実行中', queued: '待機中', done: '完了', error: '失敗', cancelled: 'キャンセル済み',
      sessionOnly: 'タスクはこのセッションのみ有効で、更新すると消去されます。ファイルは端末外に出ません。',
      cancel: 'キャンセル', retry: '再試行', remove: '削除', download: 'ダウンロード', clearDone: '完了分を消去',
      addToQueue: 'キューに追加', queuedToast: 'キューに追加しました。他のタスクを続けられます',
      progress: '進捗', file: 'ファイル', files: 'ファイル',
    },
  },
  'ko-KR': {
    taskCenter: {
      title: '작업 센터', open: '작업 센터 열기', empty: '백그라운드 작업이 없습니다',
      active: '진행 중', queued: '대기 중', done: '완료', error: '실패', cancelled: '취소됨',
      sessionOnly: '작업은 이번 세션에만 유효하며 새로고침하면 지워집니다. 파일은 기기 밖으로 나가지 않습니다.',
      cancel: '취소', retry: '재시도', remove: '제거', download: '다운로드', clearDone: '완료분 지우기',
      addToQueue: '대기열에 추가', queuedToast: '대기열에 추가했습니다. 다른 작업을 계속할 수 있습니다',
      progress: '진행률', file: '파일', files: '개 파일',
    },
  },
  'es-ES': {
    taskCenter: {
      title: 'Centro de tareas', open: 'Abrir centro de tareas', empty: 'No hay tareas en segundo plano',
      active: 'En curso', queued: 'En cola', done: 'Hecho', error: 'Fallido', cancelled: 'Cancelado',
      sessionOnly: 'Las tareas solo duran esta sesión y se borran al recargar; los archivos no salen del dispositivo.',
      cancel: 'Cancelar', retry: 'Reintentar', remove: 'Quitar', download: 'Descargar', clearDone: 'Limpiar terminadas',
      addToQueue: 'Añadir a la cola', queuedToast: 'Añadido a la cola: puedes seguir con otras tareas',
      progress: 'Progreso', file: 'archivo', files: 'archivos',
    },
  },
}
