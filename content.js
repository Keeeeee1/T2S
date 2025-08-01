/**
 * コンテンツスクリプト
 * ページ内のサジェスト表示と入力欄検出を担当
 */
(function() {
    try {
      console.log('Text Shortcut Content Script Loading...');
      
      // グローバル変数の競合を避けるためにプリフィックスを付けた変数名を使用
      const TEXT_SHORTCUT_PREFIX = 'textShortcut_';
      
      // 変数定義
      let suggestionsContainer = null;
      let suggestionItems = [];
      let currentSelection = -1;
      let isShowingSuggestions = false;
      
      // デバッグ用ログ関数
      function debugLog(...args) {
        console.log('[TextShortcut]', ...args);
      }
      
      // バックグラウンドスクリプトに読み込まれたことを通知
      try {
        chrome.runtime.sendMessage({action: "contentScriptLoaded"}, (response) => {
          console.log("Background script acknowledged load:", response);
        });
      } catch (e) {
        console.error("Failed to notify background script:", e);
      }
      
      // エラーハンドリング付きメッセージリスナー
      try {
        chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
          debugLog("Received message:", request);
          
          try {
            if (request.action === "ping") {
              debugLog("Received ping, responding");
              sendResponse({status: "alive"});
              return true;
            } else if (request.action === "showSuggestions") {
              const activeElement = document.activeElement;
              if (isInputElement(activeElement)) {
                debugLog('Showing suggestions via message');
                updateSuggestionsForActiveElement();
                sendResponse({success: true});
              } else {
                debugLog('No input element focused');
                sendResponse({success: false, reason: 'No input element focused'});
              }
              return true;
            }
          } catch (innerError) {
            debugLog("Error handling message:", innerError);
            sendResponse({error: innerError.message});
            return true;
          }
        });
      } catch (e) {
        console.error("Failed to setup message listener:", e);
      }
      
      // 入力要素かどうかを判定
      function isInputElement(element) {
        return element && (
          element.isContentEditable || 
          element.tagName === 'INPUT' || 
          element.tagName === 'TEXTAREA'
        );
      }
      
      // 入力イベントハンドラー
      function handleInputEvent(e) {
        debugLog('Input event detected');
        if (isInputElement(e.target)) {
          updateSuggestionsForActiveElement();
        }
      }
      
      // サジェスト領域外クリックのハンドラー
      function handleClickOutside(e) {
        if (suggestionsContainer && !suggestionsContainer.contains(e.target)) {
          hideSuggestions();
        }
      }
      
      // フォーカスインイベントハンドラー
      function handleFocusIn(e) {
        debugLog('Focus in event on', e.target.tagName);
        const target = e.target;
        if (isInputElement(target)) {
          // Chromeの自動入力後に表示するための遅延
          setTimeout(() => {
            if (document.activeElement === target) {
              debugLog('Showing suggestions for input element');
              updateSuggestionsForActiveElement();
            }
          }, 300);
        }
      }
      
      // フォーカスアウトイベントハンドラー
      function handleFocusOut(e) {
        debugLog('Focus out event');
        // クリックでの選択時に即座に閉じないよう少し遅延
        setTimeout(() => {
          if (!suggestionsContainer || !suggestionsContainer.contains(document.activeElement)) {
            hideSuggestions();
          }
        }, 200);
      }
      
      // キーボードナビゲーションのセットアップ
      function setupKeyboardNavigation() {
        document.addEventListener('keydown', (e) => {
          if (!suggestionsContainer || suggestionsContainer.style.display === 'none') return;
          
          switch (e.key) {
            case 'Escape':
              hideSuggestions();
              break;
            case 'ArrowDown':
              e.preventDefault();
              selectNextSuggestion();
              break;
            case 'ArrowUp':
              e.preventDefault();
              selectPreviousSuggestion();
              break;
            case 'Enter':
              if (currentSelection !== -1) {
                e.preventDefault();
                applySuggestion(currentSelection);
              }
              break;
            default:
              if ((e.key.length === 1 || e.key === 'Backspace') && isInputElement(document.activeElement)) {
                // 入力中または削除中は少し遅延してサジェストを更新
                setTimeout(updateSuggestionsForActiveElement, 50);
              }
          }
        });
      }
      
      // サジェスト表示用のコンテナを作成
      function createSuggestionsContainer() {
        debugLog('Creating suggestions container');
        if (suggestionsContainer) return suggestionsContainer;
        
        try {
          suggestionsContainer = document.createElement('div');
          suggestionsContainer.id = TEXT_SHORTCUT_PREFIX + 'container';
          suggestionsContainer.className = 'text-suggestions-container';
          suggestionsContainer.style.display = 'none';
          document.body.appendChild(suggestionsContainer);
          
          // キー操作の処理をセットアップ
          setupKeyboardNavigation();
          
          // 入力イベントの監視
          document.addEventListener('input', handleInputEvent);
          
          // クリックイベントの監視（サジェスト以外をクリックで閉じる）
          document.addEventListener('click', handleClickOutside);
          
          // フォーカスの監視
          document.addEventListener('focusin', handleFocusIn);
          document.addEventListener('focusout', handleFocusOut);
          
          return suggestionsContainer;
        } catch (e) {
          console.error("Failed to create suggestions container:", e);
          return null;
        }
      }
      
      // 現在のアクティブ要素のサジェストを更新
      function updateSuggestionsForActiveElement() {
        try {
          const activeElement = document.activeElement;
          debugLog('Updating suggestions for', activeElement?.tagName || 'unknown element');
          
          if (!isInputElement(activeElement)) {
            debugLog('Not an input element, hiding suggestions');
            hideSuggestions();
            return;
          }
          
          // テキスト項目を読み込み
          loadTextItems((items) => {
            if (items.length > 0) {
              // 自動入力候補の存在をチェック
              const hasAutocomplete = activeElement.tagName === 'INPUT' && 
                                      (activeElement.getAttribute('autocomplete') !== 'off');
              
              // サジェストを表示
              showSuggestions(items, activeElement, hasAutocomplete);
            } else {
              debugLog('No text items found, not showing suggestions');
            }
          });
        } catch (e) {
          console.error("Error updating suggestions:", e);
          // エラーが発生してもクラッシュしないように
        }
      }
      
      // テキスト項目をストレージから読み込む - エラーハンドリング強化版
      function loadTextItems(callback) {
        try {
          // テストデータ（ストレージアクセスが失敗した場合のフォールバック）
          const defaultItems = [
            { id: 1, title: 'テスト1', content: 'これはテスト文章1です。' },
            { id: 2, title: 'テスト2', content: 'これはテスト文章2です。' },
            { id: 3, title: 'テスト3', content: 'これはテスト文章3です。' }
          ];
          
          // まずsyncストレージを試す
          try {
            chrome.storage.sync.get(['textItems'], (result) => {
              if (chrome.runtime.lastError) {
                console.warn('Sync storage error:', chrome.runtime.lastError);
                tryLocalStorage(callback, defaultItems);
                return;
              }
              
              const items = result.textItems || [];
              debugLog('Found', items.length, 'items in sync storage');
              
              if (items.length > 0) {
                callback(items);
              } else {
                tryLocalStorage(callback, defaultItems);
              }
            });
          } catch (outerError) {
            console.error('Failed to access sync storage:', outerError);
            tryLocalStorage(callback, defaultItems);
          }
        } catch (criticalError) {
          console.error('Critical error in loadTextItems:', criticalError);
          // 最終手段としてデフォルトデータを使用
          callback(defaultItems);
        }
      }
  
      // ローカルストレージを試す補助関数
      function tryLocalStorage(callback, defaultItems) {
        try {
          chrome.storage.local.get(['textItems'], (localResult) => {
            if (chrome.runtime.lastError) {
              console.warn('Local storage error:', chrome.runtime.lastError);
              callback(defaultItems);
              return;
            }
            
            const localItems = localResult.textItems || [];
            debugLog('Found', localItems.length, 'items in local storage');
            
            if (localItems.length > 0) {
              callback(localItems);
            } else {
              callback(defaultItems);
            }
          });
        } catch (error) {
          console.error('Failed to access local storage:', error);
          callback(defaultItems);
        }
      }
      
      // サジェスト一覧を表示
      function showSuggestions(items, target, hasAutocomplete = false) {
        if (!suggestionsContainer) {
          createSuggestionsContainer();
        }
        
        debugLog('Showing suggestions for', items.length, 'items');
        
        // 表示位置を計算
        const rect = target.getBoundingClientRect();
        
        // サジェストを右側に表示（オートコンプリートと被らないように）
        suggestionsContainer.style.top = `${rect.top + window.scrollY}px`;
        suggestionsContainer.style.left = `${rect.right + window.scrollX + 10}px`; // 右側に10pxの余白
        suggestionsContainer.style.width = '250px'; // 横幅を長く
        suggestionsContainer.style.maxHeight = '300px';
        
        // 項目を表示
        suggestionsContainer.innerHTML = '';
        suggestionItems = items;
        currentSelection = -1;
        isShowingSuggestions = true;
        
        if (items.length === 0) {
          debugLog('No items to display');
          hideSuggestions();
          return;
        }
        
        // ヘッダーを追加
        const header = document.createElement('div');
        header.className = 'suggestion-header';
        header.textContent = 'テキスト';
        suggestionsContainer.appendChild(header);
        
        // 項目を表示
        items.forEach((item, index) => {
          const suggestionItem = createSuggestionItem(item, index);
          suggestionsContainer.appendChild(suggestionItem);
        });
        
        suggestionsContainer.style.display = 'block';
        debugLog('Suggestions displayed');
      }
      
      // サジェスト項目要素を作成
      function createSuggestionItem(item, index) {
        const suggestionItem = document.createElement('div');
        suggestionItem.className = 'suggestion-item';
        
        const title = document.createElement('span');
        title.className = 'suggestion-title';
        title.textContent = item.title || `テキスト ${item.id}`;
        
        const content = document.createElement('div');
        content.className = 'suggestion-content';
        content.textContent = item.content.length > 50 ? 
                             item.content.substr(0, 50) + '...' : 
                             item.content;
        
        suggestionItem.appendChild(title);
        suggestionItem.appendChild(content);
        
        // クリックイベントを明示的に設定
        suggestionItem.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          debugLog('Suggestion item clicked:', index);
          applySuggestion(index);
          return false;
        });
        
        return suggestionItem;
      }
      
      // サジェスト一覧を非表示
      function hideSuggestions() {
        if (suggestionsContainer) {
          suggestionsContainer.style.display = 'none';
          currentSelection = -1;
          isShowingSuggestions = false;
          debugLog('Suggestions hidden');
        }
      }
      
      // 次のサジェストを選択
      function selectNextSuggestion() {
        if (suggestionItems.length === 0) return;
        
        currentSelection = (currentSelection + 1) % suggestionItems.length;
        highlightSelectedSuggestion();
      }
      
      // 前のサジェストを選択
      function selectPreviousSuggestion() {
        if (suggestionItems.length === 0) return;
        
        currentSelection = (currentSelection - 1 + suggestionItems.length) % suggestionItems.length;
        highlightSelectedSuggestion();
      }
      
      // 選択中のサジェストをハイライト
      function highlightSelectedSuggestion() {
        const items = suggestionsContainer.querySelectorAll('.suggestion-item');
        items.forEach((item, index) => {
          if (index === currentSelection) {
            item.classList.add('selected');
          } else {
            item.classList.remove('selected');
          }
        });
      }
      
      // サジェストを適用
      function applySuggestion(index) {
        try {
          debugLog('Applying suggestion at index:', index);
          const item = suggestionItems[index];
          if (item && item.content) {
            const activeElement = document.activeElement;
            if (isInputElement(activeElement)) {
              debugLog('Applying suggestion to active element:', item.content);
              
              // 方法1: 直接ペースト試行
              const result = pasteText(item.content);
              debugLog('Direct paste result:', result);
              
              // 方法2: バックグラウンドスクリプト経由でペースト
              try {
                chrome.runtime.sendMessage({
                  action: "pasteText", 
                  text: item.content
                }, (response) => {
                  debugLog('Background paste response:', response);
                });
              } catch (e) {
                debugLog('Error sending message to background:', e);
              }
            } else {
              debugLog('No valid input element focused');
            }
          } else {
            debugLog('No item found at index:', index);
          }
          hideSuggestions();
        } catch (e) {
          console.error('Error applying suggestion:', e);
        }
      }
      
      // テキストを入力欄にペースト
      function pasteText(text) {
        try {
          const activeElement = document.activeElement;
          debugLog('Pasting text to', activeElement.tagName, 'with text:', text);
          
          // クリップボードにコピー - バックアップとして
          const clipboard = navigator.clipboard;
          if (clipboard) {
            clipboard.writeText(text).catch(err => {
              console.error('Failed to copy to clipboard:', err);
            });
          }
          
          // 入力方法1: document.execCommand
          if (activeElement.isContentEditable) {
            debugLog('Using execCommand for contentEditable');
            document.execCommand('insertText', false, text);
          }
          // 入力方法2: 直接値を設定
          else if (activeElement.tagName === 'INPUT' || activeElement.tagName === 'TEXTAREA') {
            debugLog('Using direct value setting for input/textarea');
            
            const oldValue = activeElement.value || '';
            const start = activeElement.selectionStart || 0;
            const end = activeElement.selectionEnd || 0;
            
            // 古い方法: 値を直接設定
            activeElement.value = oldValue.substring(0, start) + text + oldValue.substring(end);
            activeElement.selectionStart = activeElement.selectionEnd = start + text.length;
            
            // イベントを発火
            try {
              activeElement.dispatchEvent(new Event('input', { bubbles: true, cancelable: true }));
              activeElement.dispatchEvent(new Event('change', { bubbles: true, cancelable: true }));
            } catch (e) {
              debugLog('Error dispatching events:', e);
            }
          }
          
          // 入力方法3: GM_setClipboard+ペーストを試みる
          setTimeout(() => {
            try {
              // コンテキストメニューのペーストを実行する試み
              debugLog('Trying to simulate paste with keyboard event');
              activeElement.focus();
              
              // Ctrl+V / Cmd+V をシミュレートする
              const isMac = navigator.platform.indexOf('Mac') !== -1;
              const pasteEvent = new KeyboardEvent('keydown', {
                key: 'v',
                code: 'KeyV',
                ctrlKey: !isMac,
                metaKey: isMac,
                bubbles: true,
                cancelable: true
              });
              activeElement.dispatchEvent(pasteEvent);
            } catch (e) {
              debugLog('Error simulating paste:', e);
            }
          }, 100);
          
          return true;
        } catch (e) {
          console.error('Error pasting text:', e);
          return false;
        }
      }
      
      // デバッグ用トリガー要素の作成
      function createTriggerElement() {
        try {
          const trigger = document.createElement('div');
          trigger.id = TEXT_SHORTCUT_PREFIX + 'trigger';
          trigger.style.position = 'fixed';
          trigger.style.bottom = '10px';
          trigger.style.right = '10px';
          trigger.style.width = '20px';
          trigger.style.height = '20px';
          trigger.style.backgroundColor = 'red';
          trigger.style.borderRadius = '50%';
          trigger.style.cursor = 'pointer';
          trigger.style.zIndex = '10000';
          
          trigger.addEventListener('click', () => {
            debugLog('Debug trigger clicked');
            const activeElement = document.activeElement;
            if (isInputElement(activeElement)) {
              updateSuggestionsForActiveElement();
            } else {
              debugLog('No input element focused');
            }
          });
          
          document.body.appendChild(trigger);
          debugLog('Debug trigger created');
        } catch (e) {
          console.error("Failed to create debug trigger:", e);
        }
      }
      
      // 初期化処理
      function init() {
        try {
          debugLog('Initializing content script');
          
          // 既存のコンテナがあれば削除（重複防止）
          const existingContainer = document.getElementById(TEXT_SHORTCUT_PREFIX + 'container');
          if (existingContainer) {
            existingContainer.remove();
            debugLog('Removed existing container');
          }
          
          // コンテナ作成
          createSuggestionsContainer();
          
          // デバッグトリガー作成（開発時のみ）
          if (location.hostname === 'localhost' || location.hostname.includes('127.0.0.1')) {
            createTriggerElement();
          }
          
          // バックグラウンドスクリプトとの接続を確認
          try {
            chrome.runtime.sendMessage({action: "ping"}, (response) => {
              if (chrome.runtime.lastError) {
                debugLog("拡張機能コンテキストの問題:", chrome.runtime.lastError);
                // 続行 - 他の機能は動作する可能性がある
              } else {
                debugLog("バックグラウンドスクリプトとの接続OK");
              }
            });
          } catch (connectionError) {
            console.warn("バックグラウンドスクリプトとの接続エラー:", connectionError);
            // 続行 - 他の機能は動作する可能性がある
          }
          
          // テスト用のテキストアイテムをローカルに設定
          const testItems = [
            { id: 1, title: 'テスト1', content: 'これはテスト文章1です。' },
            { id: 2, title: 'テスト2', content: 'これはテスト文章2です。' },
            { id: 3, title: 'テスト3', content: 'これはテスト文章3です。' }
          ];
          
          try {
            chrome.storage.local.set({ textItems: testItems }, () => {
              if (chrome.runtime.lastError) {
                debugLog('ローカルストレージ保存エラー:', chrome.runtime.lastError);
              } else {
                debugLog('テストアイテムをローカルストレージに保存しました');
              }
            });
          } catch (storageError) {
            console.warn("ストレージアクセスエラー:", storageError);
            // 続行 - フォールバックメカニズムがあるため
          }
          
          debugLog('Initialization complete');
        } catch (e) {
          console.error("Error during initialization:", e);
        }
      }
  
      // ページロード完了後に初期化
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
      } else {
        // DOMが既に読み込まれている場合は即時実行
        init();
      }
      
      // 5秒後に再確認（遅延読み込みページ対応）
      setTimeout(() => {
        if (!suggestionsContainer) {
          debugLog('Delayed initialization');
          init();
        }
      }, 5000);
      
      console.log('Text Shortcut Content Script Loaded');
    } catch (error) {
      console.error("Critical error in content script:", error);
    }
  })();