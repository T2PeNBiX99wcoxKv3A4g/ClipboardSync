/**
 * The text of the site, one block per language. The language list comes from these keys, in this
 * order, so adding a block is all it takes to add a language.
 */
export const labels = {
    "en-US": {
        language: "English",
        nav: {
            home: "Home",
            docs: "Documentation",
            version: "Version"
        },
        docs: {
            setup: "Setup",
            reference: "Reference",
            history: "History"
        },
        titles: {Changelog: "Changelog"},
        footer: {
            message: "Released under the MIT License.",
            copyright: "Copyright © 2026-present yukiyosanako / ゆきよさなこ"
        },
        theme: {
            outline: "On this page",
            returnToTop: "Return to top",
            previous: "Previous",
            next: "Next",
            lastUpdated: "Last updated",
            editLink: "Edit this page",
            feedback: "Found a mistake? Open an issue",
            search: "Search",
            searchPlaceholder: "Search the documentation",
            noResults: "No results",
            loading: "Loading…",
            appearance: "Appearance",
            language: "Language",
            menu: "Menu",
            skip: "Skip to content",
            copy: "Copy",
            copied: "Copied",
            notFound: "This page does not exist.",
            backHome: "Back to the start",
            navigateHint: "↑ ↓ to navigate · Enter to open · Esc to close"
        },
        home: {
            tagline: "Copy once, paste on every device you own.",
            noteTitle: "Files on disk",
            noteText: "Transfers are encrypted, but each device's blob store is ordinary plaintext files in its local data folder. Files are deduplicated by SHA-256, a reconnect resumes from the bytes already received, and one selection is capped by the file size limit in Settings.",
            download: "Download",
            documentation: "Documentation",
            mainWindow: "The devices page: one board per paired device",
            mainWindowAlt: "The ClipboardSync devices page",
            whatTitle: "What it does",
            whatText: "ClipboardSync keeps one clipboard board across the devices you pair. Copy text, a link, an image, a file or a folder on one machine and it shows up on the others, ready to paste. Every device talks directly to the others over an encrypted session; there is no account and no server in the middle.",
            featuresTitle: "Features",
            features: [
                {
                    name: "One shared board",
                    text: "Every paired device shows the same history, grouped by the device an item came from."
                },
                {
                    name: "Text and links",
                    text: "Copying text or a URL sends it to the other devices and applies it to their clipboard."
                },
                {
                    name: "Images",
                    text: "Image copies are sent as PNG, previewed on the board and applied automatically. The size limit is yours to set."
                },
                {
                    name: "Files and folders",
                    text: "Copy files or folders recursively. Each file becomes a content-addressed blob, peers pull only the ranges they are missing, and a reconnect resumes where it stopped."
                },
                {
                    name: "Direct connections",
                    text: "Devices find each other on the local network and talk over TCP. Nothing is relayed through a third party."
                },
                {
                    name: "Encrypted sessions",
                    text: "An Ed25519 identity, fresh X25519 keys and ChaCha20-Poly1305 protect every frame."
                },
                {
                    name: "Pairing code",
                    text: "Both screens derive the same short code from the handshake, so you can compare them before trusting a device."
                },
                {
                    name: "Discovery and manual address",
                    text: "UDP discovery finds devices on the same network; an address field covers networks where broadcast is blocked."
                },
                {
                    name: "Tray and autostart",
                    text: "Close to the tray, start hidden, launch at sign-in and keep a single instance."
                }
            ],
            howTitle: "How it works",
            how: [
                "Install ClipboardSync on two devices that can reach each other on the same network.",
                "Pair them: pick a discovered device or enter its address, then compare the code shown on both screens.",
                "Copy anything. The item lands on both boards and is applied to the other clipboard; a periodic reconciliation fills in whatever a device missed."
            ],
            installTitle: "Install",
            readme: "README",
            platforms: [
                {
                    name: "Windows",
                    note: "x64 installer (.msi)"
                },
                {
                    name: "Fedora",
                    note: "x86_64 (.rpm)"
                },
                {
                    name: "Debian / Ubuntu",
                    note: "amd64 (.deb)"
                },
                {
                    name: "Arch Linux",
                    note: "x86_64 (.pkg.tar.zst)"
                }
            ],
            installWindows: "The build is self-contained: the .NET runtime is bundled. Windows 11 includes the WebView2 runtime; Windows 10 needs it installed first, from [Microsoft Edge WebView2](https://developer.microsoft.com/microsoft-edge/webview2/).",
            installLinux: "The build is self-contained: the .NET runtime is bundled. Linux needs WebKitGTK 4.1 and the AppIndicator library, which the packages pull in."
        }
    },

    "ja-JP": {
        language: "日本語",
        nav: {
            home: "ホーム",
            docs: "ドキュメント",
            version: "バージョン"
        },
        docs: {
            setup: "セットアップ",
            reference: "リファレンス",
            history: "更新履歴"
        },
        titles: {Changelog: "変更履歴"},
        footer: {
            message: "MIT ライセンスで公開しています。",
            copyright: "Copyright © 2026-present yukiyosanako / ゆきよさなこ"
        },
        theme: {
            outline: "このページ",
            returnToTop: "トップへ戻る",
            previous: "前へ",
            next: "次へ",
            lastUpdated: "最終更新",
            editLink: "このページを編集",
            feedback: "間違いを見つけましたか？Issue を作成",
            search: "検索",
            searchPlaceholder: "ドキュメントを検索",
            noResults: "見つかりませんでした",
            loading: "読み込み中…",
            appearance: "外観",
            language: "言語",
            menu: "メニュー",
            skip: "本文へ移動",
            copy: "コピー",
            copied: "コピーしました",
            notFound: "このページは存在しません。",
            backHome: "最初に戻る",
            navigateHint: "↑ ↓ で移動 · Enter で開く · Esc で閉じる"
        },
        home: {
            tagline: "一度コピーすれば、持っているすべての端末に貼り付け。",
            noteTitle: "ファイルの保存について",
            noteText: "転送は暗号化されますが、各端末の blob ストアはローカルのデータフォルダーにある通常の平文ファイルです。ファイルは SHA-256 で重複を排除し、再接続時は受信済みのバイト位置から再開します。1 回の選択は設定のファイルサイズ上限で制限されます。",
            download: "ダウンロード",
            documentation: "ドキュメント",
            mainWindow: "デバイス画面：ペアリングした端末ごとのボード",
            mainWindowAlt: "ClipboardSync のデバイス画面",
            whatTitle: "できること",
            whatText: "ClipboardSync は、ペアリングした端末の間で 1 つのクリップボードボードを共有します。ある端末でテキスト、リンク、画像、ファイル、フォルダーをコピーすると、ほかの端末に表示され、そのまま貼り付けられます。端末は暗号化されたセッションで直接通信し、アカウントも中央のサーバーもありません。",
            featuresTitle: "機能",
            features: [
                {
                    name: "1 つの共有ボード",
                    text: "ペアリングしたすべての端末が同じ履歴を表示し、項目はコピー元の端末ごとにまとまります。"
                },
                {
                    name: "テキストとリンク",
                    text: "テキストや URL をコピーすると、ほかの端末に送られ、そのクリップボードに反映されます。"
                },
                {
                    name: "画像",
                    text: "コピーした画像は PNG として送られ、ボードにプレビュー表示され、自動的にクリップボードへ反映されます。サイズ上限は変更できます。"
                },
                {
                    name: "ファイルとフォルダー",
                    text: "ファイルやフォルダーを再帰的にコピーします。各ファイルは内容定址の blob になり、ピアは不足している範囲だけを取得するため、再接続時は止まった位置から再開できます。"
                },
                {
                    name: "直接接続",
                    text: "端末はローカルネットワークで互いを見つけ、TCP で直接通信します。第三者を経由しません。"
                },
                {
                    name: "暗号化されたセッション",
                    text: "Ed25519 の識別鍵、毎回生成する X25519 鍵、ChaCha20-Poly1305 がすべてのフレームを保護します。"
                },
                {
                    name: "ペアリングコード",
                    text: "両方の画面がハンドシェイクから同じ短いコードを導出するので、端末を信頼する前に見比べられます。"
                },
                {
                    name: "検出と手動アドレス",
                    text: "UDP 検出が同じネットワーク上の端末を見つけます。ブロードキャストが使えないネットワークではアドレスを直接入力できます。"
                },
                {
                    name: "トレイと自動起動",
                    text: "閉じるとトレイに残り、非表示で起動でき、サインイン時に自動起動し、二重起動を防ぎます。"
                }
            ],
            howTitle: "使い方",
            how: [
                "同じネットワークで互いに到達できる 2 台の端末に ClipboardSync をインストールします。",
                "ペアリングします。検出された端末を選ぶかアドレスを入力し、両方の画面に出るコードを見比べます。",
                "何でもコピーします。項目は両方のボードに届き、相手のクリップボードに反映されます。定期的な照合が、取りこぼした項目を埋めます。"
            ],
            installTitle: "インストール",
            readme: "README",
            platforms: [
                {
                    name: "Windows",
                    note: "x64 インストーラー (.msi)"
                },
                {
                    name: "Fedora",
                    note: "x86_64 (.rpm)"
                },
                {
                    name: "Debian / Ubuntu",
                    note: "amd64 (.deb)"
                },
                {
                    name: "Arch Linux",
                    note: "x86_64 (.pkg.tar.zst)"
                }
            ],
            installWindows: "ビルドは自己完結型で、.NET ランタイムを同梱しています。Windows 11 には WebView2 ランタイムが含まれています。Windows 10 では [Microsoft Edge WebView2](https://developer.microsoft.com/microsoft-edge/webview2/) から先にインストールしてください。",
            installLinux: "ビルドは自己完結型で、.NET ランタイムを同梱しています。Linux では WebKitGTK 4.1 と AppIndicator ライブラリ が必要で、パッケージが自動的に導入します。"
        }
    },

    "zh-Hans": {
        language: "简体中文",
        nav: {
            home: "首页",
            docs: "文档",
            version: "版本"
        },
        docs: {
            setup: "设置",
            reference: "参考",
            history: "更新记录"
        },
        titles: {Changelog: "更新日志"},
        footer: {
            message: "以 MIT 授权发布。",
            copyright: "Copyright © 2026-present yukiyosanako / ゆきよさなこ"
        },
        theme: {
            outline: "本页内容",
            returnToTop: "返回顶部",
            previous: "上一页",
            next: "下一页",
            lastUpdated: "最后更新",
            editLink: "编辑本页",
            feedback: "发现错误？提交 issue",
            search: "搜索",
            searchPlaceholder: "搜索文档",
            noResults: "没有找到结果",
            loading: "加载中…",
            appearance: "主题",
            language: "语言",
            menu: "菜单",
            skip: "跳到正文",
            copy: "复制",
            copied: "已复制",
            notFound: "此页面不存在。",
            backHome: "返回首页",
            navigateHint: "↑ ↓ 选择 · Enter 打开 · Esc 关闭"
        },
        home: {
            tagline: "复制一次，粘贴到你的每一台设备。",
            noteTitle: "关于磁盘上的文件",
            noteText: "传输是加密的，但每台设备的 blob 存储仍是本地数据文件夹中的普通明文文件。文件按 SHA-256 去重，重新连接时会从已接收的字节位置继续；一次选择受设置中的文件大小上限限制。",
            download: "下载",
            documentation: "文档",
            mainWindow: "设备页面：每台已配对设备各自一块剪贴板",
            mainWindowAlt: "ClipboardSync 的设备页面",
            whatTitle: "它能做什么",
            whatText: "ClipboardSync 让已配对的设备共用同一块剪贴板面板。在一台设备上复制文本、链接、图片、文件或文件夹，其他设备就会出现，可以直接粘贴。每台设备都通过加密会话直接通信，不需要账号，也没有中间服务器。",
            featuresTitle: "功能",
            features: [
                {
                    name: "共享面板",
                    text: "所有已配对的设备显示同一份历史记录，项目按来源设备分组。"
                },
                {
                    name: "文本与链接",
                    text: "复制文本或 URL 时会发送到其他设备，并应用到对方的剪贴板。"
                },
                {
                    name: "图片",
                    text: "复制的图片会以 PNG 发送、在面板上预览，并自动应用到剪贴板。大小上限可以自行设置。"
                },
                {
                    name: "文件和文件夹",
                    text: "递归复制文件和文件夹。每个文件都会成为按内容寻址的 blob，对端只拉取缺少的范围，因此重新连接后会从停下的位置继续。"
                },
                {
                    name: "直接连接",
                    text: "设备会在同一局域网内找到彼此，并通过 TCP 直接通信，不经过第三方。"
                },
                {
                    name: "加密会话",
                    text: "Ed25519 身份密钥、每次重新生成的 X25519 密钥和 ChaCha20-Poly1305 保护每一个帧。"
                },
                {
                    name: "配对码",
                    text: "两边画面会从握手推导出同一组短码，让你在信任设备前先比对。"
                },
                {
                    name: "发现与手动地址",
                    text: "UDP 发现会找出同一网络上的设备；无法广播的网络可以手动输入地址。"
                },
                {
                    name: "托盘与自动启动",
                    text: "关闭后留在托盘、可隐藏启动、登录时自动启动，并避免重复打开。"
                }
            ],
            howTitle: "使用方法",
            how: [
                "在两台能互相连接的设备上安装 ClipboardSync。",
                "配对：选择发现的设备或输入地址，然后比对两边画面显示的配对码。",
                "复制任何内容。项目会出现在两边的面板，并应用到对方的剪贴板；定期核对会补上漏掉的項目。"
            ],
            installTitle: "安装",
            readme: "README",
            platforms: [
                {
                    name: "Windows",
                    note: "x64 安装程序 (.msi)"
                },
                {
                    name: "Fedora",
                    note: "x86_64 (.rpm)"
                },
                {
                    name: "Debian / Ubuntu",
                    note: "amd64 (.deb)"
                },
                {
                    name: "Arch Linux",
                    note: "x86_64 (.pkg.tar.zst)"
                }
            ],
            installWindows: "构建版本是自包含的：.NET 运行时已一并打包。Windows 11 已内置 WebView2 运行时；Windows 10 需要先安装，请从 [Microsoft Edge WebView2](https://developer.microsoft.com/microsoft-edge/webview2/) 获取。",
            installLinux: "构建版本是自包含的：.NET 运行时已一并打包。Linux 需要 WebKitGTK 4.1 和 AppIndicator 库，安装包会自动带上。"
        }
    },

    "zh-Hant": {
        language: "繁體中文",
        nav: {
            home: "首頁",
            docs: "文件",
            version: "版本"
        },
        docs: {
            setup: "設定",
            reference: "參考",
            history: "更新紀錄"
        },
        titles: {Changelog: "更新紀錄"},
        footer: {
            message: "以 MIT 授權發布。",
            copyright: "Copyright © 2026-present yukiyosanako / ゆきよさなこ"
        },
        theme: {
            outline: "本頁內容",
            returnToTop: "回到頂部",
            previous: "上一頁",
            next: "下一頁",
            lastUpdated: "最後更新",
            editLink: "編輯本頁",
            feedback: "發現錯誤？提出 issue",
            search: "搜尋",
            searchPlaceholder: "搜尋文件",
            noResults: "沒有符合的結果",
            loading: "載入中…",
            appearance: "主題",
            language: "語言",
            menu: "選單",
            skip: "跳到內容",
            copy: "複製",
            copied: "已複製",
            notFound: "此頁面不存在。",
            backHome: "回到首頁",
            navigateHint: "↑ ↓ 選擇 · Enter 開啟 · Esc 關閉"
        },
        home: {
            tagline: "複製一次，貼到你的每一台裝置。",
            noteTitle: "關於磁碟上的檔案",
            noteText: "傳輸是加密的，但每台裝置的 blob 儲存仍是本機資料夾中的一般明文檔案。檔案依 SHA-256 去重，重新連線時會從已接收的位元組位置繼續；一次選擇受設定中的檔案大小上限限制。",
            download: "下載",
            documentation: "文件",
            mainWindow: "裝置頁面：每台已配對裝置各自一塊剪貼簿看板",
            mainWindowAlt: "ClipboardSync 的裝置頁面",
            whatTitle: "它能做什麼",
            whatText: "ClipboardSync 讓已配對的裝置共用同一塊剪貼簿看板。在其中一台複製文字、連結、圖片、檔案或資料夾，其他裝置就會出現，可以直接貼上。每台裝置都透過加密工作階段直接互相通訊，不需要帳號，也沒有中間伺服器。",
            featuresTitle: "功能",
            features: [
                {
                    name: "共用看板",
                    text: "所有已配對的裝置顯示同一份歷史記錄，項目依來源裝置分組。"
                },
                {
                    name: "文字與連結",
                    text: "複製文字或 URL 時會送到其他裝置，並套用到對方的剪貼簿。"
                },
                {
                    name: "圖片",
                    text: "複製的圖片會以 PNG 傳送、在看板上預覽，並自動套用到剪貼簿。大小上限可以自行設定。"
                },
                {
                    name: "檔案與資料夾",
                    text: "遞迴複製檔案與資料夾。每個檔案都會成為依內容定址的 blob，對端只拉取缺少的範圍，因此重新連線後會從停下的位置繼續。"
                },
                {
                    name: "直接連線",
                    text: "裝置會在同一個區域網路上找到彼此，並透過 TCP 直接通訊，不經過第三方。"
                },
                {
                    name: "加密工作階段",
                    text: "Ed25519 身分金鑰、每次重新產生的 X25519 金鑰與 ChaCha20-Poly1305 保護每一個訊框。"
                },
                {
                    name: "配對碼",
                    text: "兩邊畫面會從握手推導出同一組短碼，讓你在信任裝置前先比對。"
                },
                {
                    name: "探索與手動位址",
                    text: "UDP 探索會找出同網路上的裝置；無法廣播的網路可以手動輸入位址。"
                },
                {
                    name: "系統匣與自動啟動",
                    text: "關閉後留在系統匣、可隱藏啟動、登入時自動啟動，並避免重複開啟。"
                }
            ],
            howTitle: "使用方式",
            how: [
                "在兩台能互相連線的裝置上安裝 ClipboardSync。",
                "配對：選擇探索到的裝置或輸入位址，然後比對兩邊畫面顯示的配對碼。",
                "複製任何內容。項目會出現在兩邊的看板，並套用到對方的剪貼簿；定期核對會補上漏掉的項目。"
            ],
            installTitle: "安裝",
            readme: "README",
            platforms: [
                {
                    name: "Windows",
                    note: "x64 安裝程式 (.msi)"
                },
                {
                    name: "Fedora",
                    note: "x86_64 (.rpm)"
                },
                {
                    name: "Debian / Ubuntu",
                    note: "amd64 (.deb)"
                },
                {
                    name: "Arch Linux",
                    note: "x86_64 (.pkg.tar.zst)"
                }
            ],
            installWindows: "建置版本是自包含的：.NET 執行階段已一併打包。Windows 11 已內建 WebView2 執行階段；Windows 10 需要先安裝，請從 [Microsoft Edge WebView2](https://developer.microsoft.com/microsoft-edge/webview2/) 取得。",
            installLinux: "建置版本是自包含的：.NET 執行階段已一併打包。Linux 需要 WebKitGTK 4.1 與 AppIndicator 函式庫，套件會自動帶入。"
        }
    },
};
