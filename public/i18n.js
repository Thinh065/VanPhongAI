/* Văn phòng AI — bộ đa ngôn ngữ 0 phụ thuộc (vi mặc định, en).
   API: window.VPI18n = { getLang, setLang, t, applyDom, has, LANGS, DICT }.
   Gắn chữ vào DOM qua textContent / setAttribute, không chèn mã HTML. */
(function (root) {
  'use strict';

  const STORE_KEY = 'vp-lang';
  const LANGS = ['vi', 'en'];
  const DEFAULT_LANG = 'vi';

  const DICT = {
    vi: {
      // Chung
      'app.name': 'Văn phòng AI',
      'app.local': '127.0.0.1 · Cục bộ',
      'common.ok': 'Đồng ý',
      'common.cancel': 'Hủy',
      'common.close': 'Đóng',
      'common.save': 'Lưu',
      'common.delete': 'Xóa',
      'common.edit': 'Sửa',
      'common.retry': 'Thử lại',
      'common.loading': 'Đang tải…',
      'common.empty': 'Chưa có dữ liệu',
      'common.error': 'Đã xảy ra lỗi. Vui lòng thử lại.',
      'common.copy': 'Sao chép',
      'common.copied': 'Đã chép ✓',
      'common.copyFailed': 'Không chép được',
      'common.search': 'Tìm kiếm',
      'common.refresh': 'Làm mới',
      'common.open': 'Mở',
      'common.more': 'Thêm',

      // Thanh bên
      'sidebar.newSession': 'Phiên mới',
      'sidebar.search': 'Tìm phiên, dự án…',
      'sidebar.projects': 'Dự án',
      'sidebar.sessions': 'Phiên làm việc',
      'sidebar.recent': 'Gần đây',
      'sidebar.pinned': 'Đã ghim',
      'sidebar.noSessions': 'Chưa có phiên nào',
      'sidebar.addFolder': '+ Chọn thư mục khác…',
      'sidebar.settings': 'Cài đặt',
      'sidebar.collapse': 'Thu gọn thanh bên',
      'sidebar.expand': 'Mở rộng thanh bên',
      'sidebar.office3d': 'Không gian 3D',
      'sidebar.council': 'Hội đồng',
      'sidebar.accounts': 'Tài khoản',
      'sidebar.running': 'Đang chạy',
      'sidebar.idle': 'Đang chờ',
      'sidebar.needsReview': 'Cần duyệt',

      // Khung chat
      'chat.placeholder': 'Nhắn cho trợ lý… (gõ / để xem lệnh, @ để đính kèm tệp)',
      'chat.send': 'Gửi',
      'chat.stop': 'Dừng',
      'chat.stopping': 'Đang dừng…',
      'chat.thinking': 'Đang suy nghĩ…',
      'chat.writing': 'Đang trả lời…',
      'chat.attach': 'Đính kèm tệp',
      'chat.removeFile': 'Bỏ tệp',
      'chat.model': 'Mô hình',
      'chat.mode': 'Chế độ',
      'chat.emptyTitle': 'Bắt đầu một cuộc trò chuyện',
      'chat.emptyLead': 'Mô tả việc cần làm, đính kèm tệp liên quan và chọn chế độ quyền phù hợp.',
      'chat.you': 'Bạn',
      'chat.assistant': 'Trợ lý',
      'chat.tool': 'Công cụ',
      'chat.slashEmpty': 'Không có lệnh phù hợp',
      'chat.slash.clear': 'Xóa khung chat',
      'chat.slash.plan': 'Lập kế hoạch trước khi làm',
      'chat.slash.review': 'Rà soát thay đổi hiện tại',
      'chat.slash.test': 'Chạy kiểm thử',
      'chat.slash.browser': 'Mở trình duyệt tích hợp',
      'chat.slash.terminal': 'Mở Terminal',
      'chat.sendHintEnter': 'Enter để gửi · Shift+Enter xuống dòng',
      'chat.sendHintCtrl': 'Ctrl+Enter để gửi · Enter xuống dòng',
      'chat.disconnected': 'Mất kết nối tới máy chủ cục bộ. Đang thử kết nối lại…',
      'chat.previewLive': 'Xem trực tiếp',

      // Chế độ quyền
      'perm.title': 'Chế độ quyền',
      'perm.ask': 'Hỏi trước',
      'perm.askDesc': 'Trợ lý hỏi ý bạn trước mỗi thao tác sửa tệp hoặc chạy lệnh.',
      'perm.edit': 'Tự sửa mã',
      'perm.editDesc': 'Trợ lý tự sửa tệp trong dự án, vẫn hỏi trước lệnh có rủi ro.',
      'perm.plan': 'Lập kế hoạch',
      'perm.planDesc': 'Chỉ đọc và đề xuất kế hoạch, không thay đổi tệp nào.',

      // Trình duyệt tích hợp
      'browser.title': 'Trình duyệt tích hợp',
      'browser.back': 'Lùi',
      'browser.forward': 'Tiến',
      'browser.reload': 'Tải lại',
      'browser.urlPlaceholder': 'Nhập địa chỉ, ví dụ localhost:3000',
      'browser.viewport': 'Khung màn hình',
      'browser.desktop': 'Desktop 100%',
      'browser.tablet': 'Tablet 768px',
      'browser.mobile': 'Mobile 390px',
      'browser.openExternal': 'Mở ngoài ↗',
      'browser.close': 'Đóng trình duyệt',
      'browser.ports': 'Máy chủ cục bộ',
      'browser.scanPorts': 'Quét cổng',
      'browser.scanning': 'Đang quét…',
      'browser.noPorts': 'Chưa thấy máy chủ cục bộ nào đang chạy',
      'browser.portsError': 'Không quét được cổng',
      'browser.blank': 'Nhập địa chỉ hoặc chọn một máy chủ cục bộ để xem.',
      'browser.note': 'Nếu trang ngoài chặn nhúng (X-Frame-Options), hãy bấm “Mở ngoài ↗”.',
      'browser.artifact': 'Bản xem trực tiếp',
      'browser.artifactError': 'Không mở được bản xem trực tiếp',
      'browser.invalidUrl': 'Địa chỉ không hợp lệ',

      // Inspector: Môi trường / Tệp / Git
      'ins.env': 'Môi trường',
      'ins.files': 'Tệp',
      'ins.git': 'Git',
      'ins.envEmpty': 'Chưa có thông tin môi trường',
      'ins.filesEmpty': 'Thư mục trống',
      'ins.gitClean': 'Không có thay đổi chưa commit',
      'ins.gitChanged': '{n} tệp thay đổi',
      'ins.branch': 'Nhánh',
      'ins.openFile': 'Mở tệp',
      'ins.attachFile': 'Đính kèm vào khung chat',
      'ins.viewDiff': 'Xem thay đổi',
      'ins.added': 'Thêm',
      'ins.deleted': 'Xóa',
      'ins.modified': 'Sửa',

      // Terminal
      'term.title': 'Terminal',
      'term.placeholder': 'Nhập lệnh rồi nhấn Enter',
      'term.run': 'Chạy',
      'term.clear': 'Xóa màn hình',
      'term.close': 'Đóng Terminal',
      'term.running': 'Đang chạy…',
      'term.exit': 'Kết thúc với mã {code}',
      'term.denied': 'Lệnh này cần bạn phê duyệt trước khi chạy',

      // Cài đặt chung
      'settings.title': 'Cài đặt chung',
      'settings.lead': 'Tùy chỉnh giao diện, cơ chế phê duyệt và phím tắt soạn thảo.',
      'settings.theme': 'Chế độ giao diện',
      'settings.themeLight': 'Folvra Vellum',
      'settings.themeLightDesc': 'Nền giấy sáng ấm, chữ tương phản cao, dịu mắt khi đọc lâu.',
      'settings.themeDark': 'Studio Dark',
      'settings.themeDarkDesc': 'Nền tối ấm cho lập trình, làm nổi bật thay đổi mã nguồn.',
      'settings.language': 'Ngôn ngữ hiển thị',
      'settings.languageDesc': 'Chọn ngôn ngữ cho toàn bộ giao diện. Áp dụng ngay, không cần tải lại.',
      'settings.langVi': 'Tiếng Việt',
      'settings.langEn': 'English',
      'settings.exec': 'Thực thi & Phê duyệt',
      'settings.hitl': 'Chủ duyệt trước khi áp dụng',
      'settings.hitlDesc': 'Dừng lại chờ bạn phê duyệt trước khi gộp nhánh hoặc áp dụng thay đổi.',
      'settings.worktree': 'Cô lập bằng Git Worktree',
      'settings.worktreeDesc': 'Tạo worktree riêng cho mỗi phiên mới để bảo toàn nhánh chính.',
      'settings.showAuto': 'Hiển thị phiên tự động',
      'settings.showAutoDesc': 'Hiện cả các phiên chạy nền trong danh sách dự án.',
      'settings.input': 'Ô nhập tin nhắn',
      'settings.sendKey': 'Phím gửi tin nhắn',
      'settings.sendKeyDesc': 'Chọn tổ hợp phím gửi trong khung chat và màn hình tạo phiên.',

      // Thanh bên kiểu Claude Desktop
      'nav.new': 'Tạo mới',
      'nav.search': 'Tìm kiếm',
      'nav.projects': 'Dự án',
      'nav.library': 'Thư viện',
      'nav.plugins': 'Tiện ích',
      'nav.more': 'Thêm',
      'nav.scheduled': 'Lịch tự động',
      'nav.explore': 'Khám phá',
      'nav.editSidebar': 'Tùy chỉnh thanh bên…',
      'nav.beta': 'Beta',

      // Trung tâm thanh bên (chung)
      'sb.offline': 'Không kết nối được máy chủ cục bộ.',
      'sb.httpError': 'Máy chủ trả lỗi {code}.',
      'sb.confirmDelete': 'Bấm lần nữa để xóa',
      'sb.on': 'Đang bật',
      'sb.off': 'Đang tắt',
      'sb.more.empty': 'Mọi mục đều đang ở thanh bên.',

      // Tìm kiếm toàn cục
      'sb.search.title': 'Tìm kiếm',
      'sb.search.placeholder': 'Tìm phiên chat, dự án, thư viện, tiện ích…',
      'sb.search.results': 'Kết quả',
      'sb.search.hint': '↑↓ để chọn · Enter để mở · Ctrl+Shift+F mở nhanh',
      'sb.search.sessions': 'Phiên chat',
      'sb.search.projects': 'Dự án',
      'sb.search.library': 'Thư viện',
      'sb.search.plugins': 'Tiện ích',
      'sb.search.openProject': 'Mở bộ chọn thư mục dự án',
      'sb.search.empty': 'Không tìm thấy kết quả cho “{q}”.',
      'sb.search.nothing': 'Chưa có dữ liệu để tìm.',

      // Thư viện
      'sb.lib.title': 'Thư viện của bạn',
      'sb.lib.lead': 'Bản xem trước HTML/SVG và mẫu lệnh đã lưu trên máy, mở lại chỉ với một cú bấm.',
      'sb.lib.all': 'Tất cả',
      'sb.lib.artifact': 'Artifact',
      'sb.lib.prompt': 'Mẫu lệnh',
      'sb.lib.filter': 'Lọc theo tên…',
      'sb.lib.new': '+ Lưu mẫu mới',
      'sb.lib.kind': 'Loại',
      'sb.lib.kindPrompt': 'Mẫu lệnh',
      'sb.lib.kindArtifact': 'Artifact HTML/SVG',
      'sb.lib.lang': 'Định dạng',
      'sb.lib.titleLabel': 'Tên',
      'sb.lib.titlePh': 'Tên gợi nhớ, ví dụ: Rà soát bảo mật nhanh',
      'sb.lib.content': 'Nội dung',
      'sb.lib.contentPh': 'Nội dung mẫu lệnh hoặc mã HTML/SVG…',
      'sb.lib.needContent': 'Hãy nhập nội dung trước khi lưu.',
      'sb.lib.saved': 'Đã lưu vào Thư viện.',
      'sb.lib.deleted': 'Đã xóa khỏi Thư viện.',
      'sb.lib.preview': 'Xem trực tiếp',
      'sb.lib.insert': 'Chèn vào chat',
      'sb.lib.empty': 'Thư viện còn trống. Bấm “+ Lưu mẫu mới” để thêm mẫu lệnh hoặc bản xem trước.',
      'sb.lib.noMatch': 'Không có mục nào khớp bộ lọc.',
      'sb.lib.missing': 'Mục này không còn trong Thư viện.',

      // Tiện ích
      'sb.plug.title': 'Tiện ích',
      'sb.plug.lead': 'Tính năng tích hợp, kỹ năng cục bộ và máy chủ MCP đã cài trên máy. Tắt mục nào thì trợ lý thôi dùng mục đó.',
      'sb.plug.filter': 'Lọc tiện ích…',
      'sb.plug.count': '{on}/{total} đang bật',
      'sb.plug.builtin': 'Tích hợp sẵn',
      'sb.plug.builtinTag': 'Sẵn có',
      'sb.plug.skill': 'Kỹ năng cục bộ',
      'sb.plug.plugin': 'Plugin & MCP',
      'sb.plug.enabled': 'Đã bật “{name}”.',
      'sb.plug.disabled': 'Đã tắt “{name}”.',
      'sb.plug.empty': 'Chưa phát hiện tiện ích nào trên máy.',
      'sb.plug.noMatch': 'Không có tiện ích nào khớp bộ lọc.',

      // Lịch tự động
      'sb.sch.title': 'Lịch tự động',
      'sb.sch.lead': 'Tự chạy lệnh kiểm thử hoặc nhắc trợ lý định kỳ ngay trên máy này khi văn phòng đang mở.',
      'sb.sch.new': '+ Tạo lịch mới',
      'sb.sch.create': 'Tạo lịch',
      'sb.sch.name': 'Tên lịch',
      'sb.sch.namePh': 'Ví dụ: Chạy kiểm thử mỗi giờ',
      'sb.sch.kind': 'Loại',
      'sb.sch.kindCommand': 'Lệnh Terminal',
      'sb.sch.kindPrompt': 'Nhắc trợ lý',
      'sb.sch.target': 'Nội dung',
      'sb.sch.targetCommandPh': 'Lệnh cần chạy, ví dụ: node tools/verify-phien.cjs',
      'sb.sch.targetPromptPh': 'Nội dung nhắc trợ lý, ví dụ: Tóm tắt thay đổi Git hôm nay',
      'sb.sch.interval': 'Tần suất',
      'sb.sch.everyMinutes': 'Mỗi {n} phút',
      'sb.sch.everyHours': 'Mỗi {n} giờ',
      'sb.sch.everyDays': 'Mỗi {n} ngày',
      'sb.sch.inProject': 'Chạy trong dự án: {name}',
      'sb.sch.noProject': 'Chưa chọn dự án — lịch sẽ chạy trong thư mục văn phòng.',
      'sb.sch.needName': 'Hãy đặt tên cho lịch.',
      'sb.sch.needTarget': 'Hãy nhập lệnh hoặc nội dung nhắc.',
      'sb.sch.created': 'Đã tạo lịch tự động.',
      'sb.sch.deleted': 'Đã xóa lịch.',
      'sb.sch.runNow': 'Chạy ngay',
      'sb.sch.running': 'Đang chạy…',
      'sb.sch.runningName': 'Đang chạy “{name}”…',
      'sb.sch.ranOk': 'Đã chạy xong “{name}”.',
      'sb.sch.ranError': '“{name}” chạy có lỗi.',
      'sb.sch.statusOk': 'Thành công',
      'sb.sch.statusError': 'Lỗi',
      'sb.sch.statusIdle': 'Chưa chạy',
      'sb.sch.lastRun': 'Lần chạy gần nhất {when}',
      'sb.sch.nextRun': 'Lần tới {when}',
      'sb.sch.never': 'Chưa chạy lần nào',
      'sb.sch.paused': 'Đang tạm dừng',
      'sb.sch.empty': 'Chưa có lịch tự động nào. Bấm “+ Tạo lịch mới” để bắt đầu.',

      // Khám phá
      'sb.exp.title': 'Khám phá',
      'sb.exp.lead': 'Mẫu công việc dựng sẵn. Bấm một thẻ để chạy ngay trong dự án đang mở.',
      'sb.exp.run': 'Chạy mẫu này',
      'sb.exp.openArtifact': 'Mở bản mẫu',
      'sb.exp.preview': 'Xem trực tiếp',
      'sb.exp.empty': 'Chưa có mẫu nào.',

      // Tùy chỉnh thanh bên
      'sb.edit.title': 'Tùy chỉnh thanh bên',
      'sb.edit.lead': 'Chọn mục nào ghim ở thanh bên, mục nào gom vào “Thêm”, mục nào ẩn đi. Áp dụng ngay.',
      'sb.edit.main': 'Thanh bên',
      'sb.edit.more': 'Trong mục Thêm',
      'sb.edit.hidden': 'Ẩn',
      'sb.edit.reset': 'Đặt lại mặc định',
      'sb.edit.resetDone': 'Đã đặt lại như mặc định.',
      'sb.edit.applied': 'Đã áp dụng.',
      'sb.edit.done': 'Xong',
      'sb.edit.note': '“Tạo mới” và “Thêm” luôn hiển thị.',
    },

    en: {
      'app.name': 'AI Office',
      'app.local': '127.0.0.1 · Local',
      'common.ok': 'OK',
      'common.cancel': 'Cancel',
      'common.close': 'Close',
      'common.save': 'Save',
      'common.delete': 'Delete',
      'common.edit': 'Edit',
      'common.retry': 'Retry',
      'common.loading': 'Loading…',
      'common.empty': 'Nothing here yet',
      'common.error': 'Something went wrong. Please try again.',
      'common.copy': 'Copy',
      'common.copied': 'Copied ✓',
      'common.copyFailed': 'Copy failed',
      'common.search': 'Search',
      'common.refresh': 'Refresh',
      'common.open': 'Open',
      'common.more': 'More',

      'sidebar.newSession': 'New session',
      'sidebar.search': 'Search sessions, projects…',
      'sidebar.projects': 'Projects',
      'sidebar.sessions': 'Sessions',
      'sidebar.recent': 'Recent',
      'sidebar.pinned': 'Pinned',
      'sidebar.noSessions': 'No sessions yet',
      'sidebar.addFolder': '+ Choose another folder…',
      'sidebar.settings': 'Settings',
      'sidebar.collapse': 'Collapse sidebar',
      'sidebar.expand': 'Expand sidebar',
      'sidebar.office3d': '3D Space',
      'sidebar.council': 'Council',
      'sidebar.accounts': 'Accounts',
      'sidebar.running': 'Running',
      'sidebar.idle': 'Idle',
      'sidebar.needsReview': 'Needs review',

      'chat.placeholder': 'Message the assistant… (type / for commands, @ to attach files)',
      'chat.send': 'Send',
      'chat.stop': 'Stop',
      'chat.stopping': 'Stopping…',
      'chat.thinking': 'Thinking…',
      'chat.writing': 'Responding…',
      'chat.attach': 'Attach file',
      'chat.removeFile': 'Remove file',
      'chat.model': 'Model',
      'chat.mode': 'Mode',
      'chat.emptyTitle': 'Start a conversation',
      'chat.emptyLead': 'Describe the task, attach relevant files and pick a permission mode.',
      'chat.you': 'You',
      'chat.assistant': 'Assistant',
      'chat.tool': 'Tool',
      'chat.slashEmpty': 'No matching commands',
      'chat.slash.clear': 'Clear chat',
      'chat.slash.plan': 'Plan before acting',
      'chat.slash.review': 'Review current changes',
      'chat.slash.test': 'Run tests',
      'chat.slash.browser': 'Open built-in browser',
      'chat.slash.terminal': 'Open Terminal',
      'chat.sendHintEnter': 'Enter to send · Shift+Enter for new line',
      'chat.sendHintCtrl': 'Ctrl+Enter to send · Enter for new line',
      'chat.disconnected': 'Lost connection to the local server. Reconnecting…',
      'chat.previewLive': 'Live preview',

      'perm.title': 'Permission mode',
      'perm.ask': 'Ask first',
      'perm.askDesc': 'The assistant asks before every file edit or command.',
      'perm.edit': 'Auto-edit',
      'perm.editDesc': 'The assistant edits project files on its own, but asks before risky commands.',
      'perm.plan': 'Plan',
      'perm.planDesc': 'Read-only: proposes a plan without changing any files.',

      'browser.title': 'Built-in browser',
      'browser.back': 'Back',
      'browser.forward': 'Forward',
      'browser.reload': 'Reload',
      'browser.urlPlaceholder': 'Enter an address, e.g. localhost:3000',
      'browser.viewport': 'Viewport',
      'browser.desktop': 'Desktop 100%',
      'browser.tablet': 'Tablet 768px',
      'browser.mobile': 'Mobile 390px',
      'browser.openExternal': 'Open externally ↗',
      'browser.close': 'Close browser',
      'browser.ports': 'Local servers',
      'browser.scanPorts': 'Scan ports',
      'browser.scanning': 'Scanning…',
      'browser.noPorts': 'No local servers detected',
      'browser.portsError': 'Could not scan ports',
      'browser.blank': 'Enter an address or pick a local server to preview.',
      'browser.note': 'If an external site blocks embedding (X-Frame-Options), use “Open externally ↗”.',
      'browser.artifact': 'Live preview',
      'browser.artifactError': 'Could not open live preview',
      'browser.invalidUrl': 'Invalid address',

      'ins.env': 'Environment',
      'ins.files': 'Files',
      'ins.git': 'Git',
      'ins.envEmpty': 'No environment information yet',
      'ins.filesEmpty': 'Empty folder',
      'ins.gitClean': 'No uncommitted changes',
      'ins.gitChanged': '{n} files changed',
      'ins.branch': 'Branch',
      'ins.openFile': 'Open file',
      'ins.attachFile': 'Attach to chat',
      'ins.viewDiff': 'View changes',
      'ins.added': 'Added',
      'ins.deleted': 'Deleted',
      'ins.modified': 'Modified',

      'term.title': 'Terminal',
      'term.placeholder': 'Type a command and press Enter',
      'term.run': 'Run',
      'term.clear': 'Clear',
      'term.close': 'Close Terminal',
      'term.running': 'Running…',
      'term.exit': 'Exited with code {code}',
      'term.denied': 'This command requires your approval before running',

      'settings.title': 'General settings',
      'settings.lead': 'Customize appearance, approval flow and composer shortcuts.',
      'settings.theme': 'Appearance',
      'settings.themeLight': 'Folvra Vellum',
      'settings.themeLightDesc': 'Warm light paper with high-contrast ink, easy on the eyes.',
      'settings.themeDark': 'Studio Dark',
      'settings.themeDarkDesc': 'Warm dark canvas for coding that makes diffs stand out.',
      'settings.language': 'Display language',
      'settings.languageDesc': 'Choose the language for the whole interface. Applies instantly.',
      'settings.langVi': 'Tiếng Việt',
      'settings.langEn': 'English',
      'settings.exec': 'Execution & Approval',
      'settings.hitl': 'Owner approval before applying',
      'settings.hitlDesc': 'Pause for your approval before merging branches or applying changes.',
      'settings.worktree': 'Isolate with Git Worktree',
      'settings.worktreeDesc': 'Create a dedicated worktree for each new session to protect the main branch.',
      'settings.showAuto': 'Show automated sessions',
      'settings.showAutoDesc': 'Include background sessions in the project list.',
      'settings.input': 'Message input',
      'settings.sendKey': 'Send key',
      'settings.sendKeyDesc': 'Choose the send shortcut for the chat and new-session composer.',

      'nav.new': 'New',
      'nav.search': 'Search',
      'nav.projects': 'Projects',
      'nav.library': 'Your library',
      'nav.plugins': 'Plugins',
      'nav.more': 'More',
      'nav.scheduled': 'Scheduled',
      'nav.explore': 'Explore',
      'nav.editSidebar': 'Edit sidebar…',
      'nav.beta': 'Beta',

      'sb.offline': 'Could not reach the local server.',
      'sb.httpError': 'Server returned error {code}.',
      'sb.confirmDelete': 'Click again to delete',
      'sb.on': 'On',
      'sb.off': 'Off',
      'sb.more.empty': 'Every item is pinned to the sidebar.',

      'sb.search.title': 'Search',
      'sb.search.placeholder': 'Search chats, projects, library, plugins…',
      'sb.search.results': 'Results',
      'sb.search.hint': '↑↓ to select · Enter to open · Ctrl+Shift+F to open quickly',
      'sb.search.sessions': 'Chats',
      'sb.search.projects': 'Projects',
      'sb.search.library': 'Library',
      'sb.search.plugins': 'Plugins',
      'sb.search.openProject': 'Open the project folder picker',
      'sb.search.empty': 'No results for “{q}”.',
      'sb.search.nothing': 'Nothing to search yet.',

      'sb.lib.title': 'Your library',
      'sb.lib.lead': 'Saved HTML/SVG previews and prompt templates on this machine, one click to reuse.',
      'sb.lib.all': 'All',
      'sb.lib.artifact': 'Artifacts',
      'sb.lib.prompt': 'Prompts',
      'sb.lib.filter': 'Filter by name…',
      'sb.lib.new': '+ Save new item',
      'sb.lib.kind': 'Type',
      'sb.lib.kindPrompt': 'Prompt',
      'sb.lib.kindArtifact': 'HTML/SVG artifact',
      'sb.lib.lang': 'Format',
      'sb.lib.titleLabel': 'Name',
      'sb.lib.titlePh': 'A memorable name, e.g. Quick security review',
      'sb.lib.content': 'Content',
      'sb.lib.contentPh': 'Prompt text or HTML/SVG code…',
      'sb.lib.needContent': 'Enter some content before saving.',
      'sb.lib.saved': 'Saved to your library.',
      'sb.lib.deleted': 'Removed from your library.',
      'sb.lib.preview': 'Live preview',
      'sb.lib.insert': 'Insert into chat',
      'sb.lib.empty': 'Your library is empty. Click “+ Save new item” to add a prompt or preview.',
      'sb.lib.noMatch': 'No items match this filter.',
      'sb.lib.missing': 'This item is no longer in your library.',

      'sb.plug.title': 'Plugins',
      'sb.plug.lead': 'Built-in features, local skills and MCP servers installed on this machine. Turn one off and the assistant stops using it.',
      'sb.plug.filter': 'Filter plugins…',
      'sb.plug.count': '{on}/{total} enabled',
      'sb.plug.builtin': 'Built-in',
      'sb.plug.builtinTag': 'Built-in',
      'sb.plug.skill': 'Local skills',
      'sb.plug.plugin': 'Plugins & MCP',
      'sb.plug.enabled': 'Enabled “{name}”.',
      'sb.plug.disabled': 'Disabled “{name}”.',
      'sb.plug.empty': 'No plugins detected on this machine.',
      'sb.plug.noMatch': 'No plugins match this filter.',

      'sb.sch.title': 'Scheduled',
      'sb.sch.lead': 'Run test commands or prompt the assistant on a schedule, locally, while the office is open.',
      'sb.sch.new': '+ New schedule',
      'sb.sch.create': 'Create schedule',
      'sb.sch.name': 'Name',
      'sb.sch.namePh': 'e.g. Run tests every hour',
      'sb.sch.kind': 'Type',
      'sb.sch.kindCommand': 'Terminal command',
      'sb.sch.kindPrompt': 'Assistant prompt',
      'sb.sch.target': 'Content',
      'sb.sch.targetCommandPh': 'Command to run, e.g. node tools/verify-phien.cjs',
      'sb.sch.targetPromptPh': 'Prompt for the assistant, e.g. Summarize today’s Git changes',
      'sb.sch.interval': 'Frequency',
      'sb.sch.everyMinutes': 'Every {n} min',
      'sb.sch.everyHours': 'Every {n} h',
      'sb.sch.everyDays': 'Every {n} days',
      'sb.sch.inProject': 'Runs in project: {name}',
      'sb.sch.noProject': 'No project selected — runs in the office folder.',
      'sb.sch.needName': 'Give the schedule a name.',
      'sb.sch.needTarget': 'Enter a command or prompt.',
      'sb.sch.created': 'Schedule created.',
      'sb.sch.deleted': 'Schedule deleted.',
      'sb.sch.runNow': 'Run now',
      'sb.sch.running': 'Running…',
      'sb.sch.runningName': 'Running “{name}”…',
      'sb.sch.ranOk': 'Finished “{name}”.',
      'sb.sch.ranError': '“{name}” finished with errors.',
      'sb.sch.statusOk': 'Succeeded',
      'sb.sch.statusError': 'Failed',
      'sb.sch.statusIdle': 'Not run yet',
      'sb.sch.lastRun': 'Last run {when}',
      'sb.sch.nextRun': 'Next {when}',
      'sb.sch.never': 'Never run',
      'sb.sch.paused': 'Paused',
      'sb.sch.empty': 'No schedules yet. Click “+ New schedule” to start.',

      'sb.exp.title': 'Explore',
      'sb.exp.lead': 'Ready-made task templates. Click a card to run it in the current project.',
      'sb.exp.run': 'Run this template',
      'sb.exp.openArtifact': 'Open prototype',
      'sb.exp.preview': 'Live preview',
      'sb.exp.empty': 'No templates yet.',

      'sb.edit.title': 'Edit sidebar',
      'sb.edit.lead': 'Choose which items are pinned to the sidebar, tucked into “More”, or hidden. Applies instantly.',
      'sb.edit.main': 'Sidebar',
      'sb.edit.more': 'In More',
      'sb.edit.hidden': 'Hidden',
      'sb.edit.reset': 'Reset to default',
      'sb.edit.resetDone': 'Restored the default layout.',
      'sb.edit.applied': 'Applied.',
      'sb.edit.done': 'Done',
      'sb.edit.note': '“New” and “More” are always visible.',
    },
  };

  function normLang(lang) {
    const s = String(lang || '').toLowerCase().slice(0, 2);
    return LANGS.includes(s) ? s : DEFAULT_LANG;
  }

  function readStored() {
    try {
      const v = root.localStorage && root.localStorage.getItem(STORE_KEY);
      return v ? normLang(v) : null;
    } catch {
      return null;
    }
  }

  let current = readStored() || DEFAULT_LANG;

  function getLang() {
    return current;
  }

  function has(key) {
    return Object.prototype.hasOwnProperty.call(DICT[current], key) ||
      Object.prototype.hasOwnProperty.call(DICT[DEFAULT_LANG], key);
  }

  function fill(str, vars) {
    if (!vars || typeof vars !== 'object') return str;
    return str.replace(/\{(\w+)\}/g, (m, name) =>
      Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : m);
  }

  function t(key, vars) {
    const k = String(key || '');
    const table = DICT[current] || DICT[DEFAULT_LANG];
    let str = Object.prototype.hasOwnProperty.call(table, k) ? table[k] : undefined;
    if (str === undefined && Object.prototype.hasOwnProperty.call(DICT[DEFAULT_LANG], k)) {
      str = DICT[DEFAULT_LANG][k];
    }
    if (str === undefined) return k;
    return fill(str, vars);
  }

  function readVars(node) {
    const raw = node.getAttribute('data-i18n-vars');
    if (!raw) return undefined;
    try {
      const v = JSON.parse(raw);
      return v && typeof v === 'object' ? v : undefined;
    } catch {
      return undefined;
    }
  }

  function applyDom(scope) {
    const doc = root.document;
    const base = scope || doc;
    if (!base || typeof base.querySelectorAll !== 'function') return 0;
    let count = 0;
    const pick = (sel) => {
      const list = Array.from(base.querySelectorAll(sel));
      if (base.matches && base.matches(sel)) list.unshift(base);
      return list;
    };
    for (const node of pick('[data-i18n]')) {
      const key = node.getAttribute('data-i18n');
      if (!key) continue;
      node.textContent = t(key, readVars(node));
      count++;
    }
    for (const node of pick('[data-i18n-placeholder]')) {
      const key = node.getAttribute('data-i18n-placeholder');
      if (!key) continue;
      node.setAttribute('placeholder', t(key, readVars(node)));
      count++;
    }
    for (const node of pick('[data-i18n-title]')) {
      const key = node.getAttribute('data-i18n-title');
      if (!key) continue;
      const val = t(key, readVars(node));
      node.setAttribute('title', val);
      if (!node.hasAttribute('aria-label') || node.hasAttribute('data-i18n-aria')) {
        node.setAttribute('aria-label', val);
        node.setAttribute('data-i18n-aria', '');
      }
      count++;
    }
    return count;
  }

  function setLang(lang) {
    const next = normLang(lang);
    const changed = next !== current;
    current = next;
    try { if (root.localStorage) root.localStorage.setItem(STORE_KEY, next); } catch {}
    const doc = root.document;
    if (doc && doc.documentElement) doc.documentElement.lang = next;
    if (doc) applyDom(doc);
    if (typeof root.dispatchEvent === 'function' && typeof root.CustomEvent === 'function') {
      root.dispatchEvent(new root.CustomEvent('vp-lang-change', { detail: { lang: next, changed } }));
    }
    return next;
  }

  const api = { getLang, setLang, t, applyDom, has, LANGS: LANGS.slice(), DICT };

  if (root.document) {
    const boot = () => {
      if (root.document.documentElement) root.document.documentElement.lang = current;
      applyDom(root.document);
    };
    if (root.document.readyState === 'loading') {
      root.document.addEventListener('DOMContentLoaded', boot, { once: true });
    } else {
      boot();
    }
    if (typeof root.addEventListener === 'function') {
      root.addEventListener('storage', (e) => {
        if (e.key === STORE_KEY && e.newValue && normLang(e.newValue) !== current) setLang(e.newValue);
      });
    }
  }

  root.VPI18n = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
