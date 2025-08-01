/**
 * ポップアップ画面のスクリプト
 * 設定画面のUIと設定の保存を担当
 */
document.addEventListener('DOMContentLoaded', function() {
    console.log('Popup loaded');
    
    // 要素の取得
    const container = document.getElementById('shortcut-container');
    const saveButton = document.getElementById('save-btn');
    const testButton = document.getElementById('test-btn');
    const statusText = document.getElementById('status');
    const shortcuts = 9; // 設定できる項目の数
    
    // テストボタンのクリックイベント
    testButton.addEventListener('click', () => {
      testSuggestions();
    });
    
    // サジェスト表示をテストする関数
    function testSuggestions() {
      chrome.tabs.query({active: true, currentWindow: true}, (tabs) => {
        if (tabs.length > 0) {
          // まずURLをチェック
          const currentUrl = tabs[0].url;
          
          // chrome:// URLなど、アクセスできないURLの場合は対応するメッセージを表示
          if (currentUrl.startsWith('chrome://') || 
              currentUrl.startsWith('chrome-extension://') || 
              currentUrl.startsWith('devtools://') ||
              currentUrl.startsWith('file://')) {
            showStatus(`このページではサジェスト機能を使用できません (${currentUrl})<br>ウェブサイトでお試しください。`, false);
            return;
          }
          
          try {
            // まずコンテンツスクリプトの存在を確認
            chrome.tabs.sendMessage(tabs[0].id, {action: "ping"}, (pingResponse) => {
              const err = chrome.runtime.lastError;
              if (err) {
                console.error('コンテンツスクリプトが見つかりません:', err);
                
                // content.jsを手動で注入してみる
                chrome.scripting.executeScript({
                  target: { tabId: tabs[0].id },
                  files: ['content.js']
                }).then(() => {
                  console.log('コンテンツスクリプトを注入しました');
                  
                  // CSSも注入
                  return chrome.scripting.insertCSS({
                    target: { tabId: tabs[0].id },
                    files: ['suggestion.css']
                  });
                }).then(() => {
                  console.log('CSSを注入しました');
                  // 少し待ってからサジェスト表示を試みる
                  setTimeout(() => {
                    trySendingShowSuggestions(tabs[0].id);
                  }, 500);
                }).catch(injectErr => {
                  console.error('スクリプト注入エラー:', injectErr);
                  showStatus(`スクリプト注入エラー: ${injectErr.message}<br>このページではサジェスト機能を使用できない可能性があります。`, false);
                });
              } else {
                // コンテンツスクリプトが存在する場合
                console.log('コンテンツスクリプトが見つかりました');
                trySendingShowSuggestions(tabs[0].id);
              }
            });
          } catch (e) {
            console.error('メッセージ送信エラー:', e);
            showStatus('エラー: ' + e.message, false);
          }
        } else {
          showStatus('アクティブなタブが見つかりません。', false);
        }
      });
    }
    
    // サジェスト表示メッセージを送信する関数
    function trySendingShowSuggestions(tabId) {
      try {
        chrome.tabs.sendMessage(tabId, {action: "showSuggestions"}, (response) => {
          const err = chrome.runtime.lastError;
          if (err) {
            console.error('サジェスト表示エラー:', err);
            showStatus('エラー: サジェスト表示に失敗しました。ページをリロードしてみてください。', false);
          } else if (response && response.success) {
            showStatus('サジェストを表示しました。入力欄にフォーカスしてください。', true);
          } else if (response) {
            showStatus(`サジェスト表示失敗: ${response.reason || '原因不明'}`, false);
          } else {
            showStatus('応答がありません。ページをリロードしてみてください。', false);
          }
        });
      } catch (e) {
        console.error('showSuggestions送信エラー:', e);
        showStatus('エラー: ' + e.message, false);
      }
    }
    
    // ステータス表示関数
    function showStatus(message, isSuccess) {
      statusText.innerHTML = message;
      statusText.classList.remove('status-success', 'status-error');
      statusText.classList.add(isSuccess ? 'status-success' : 'status-error');
      statusText.style.display = 'block';
      
      if (isSuccess) {
        setTimeout(() => {
          statusText.style.display = 'none';
        }, 3000);
      }
    }
    
    // ストレージからテキスト設定を読み込む
    chrome.storage.sync.get(['textItems'], (result) => {
      const textItems = result.textItems || [];
      console.log('Loaded text items:', textItems);
      
      // ショートカット設定フォームを作成
      for (let i = 1; i <= shortcuts; i++) {
        const item = textItems.find(item => item.id === i) || { id: i, title: '', content: '' };
        createShortcutGroup(container, item, i);
      }
    });
    
    // ショートカットグループを作成する関数
    function createShortcutGroup(container, item, index) {
      const shortcutGroup = document.createElement('div');
      shortcutGroup.className = 'shortcut-group';
      
      const shortcutHeader = document.createElement('div');
      shortcutHeader.className = 'shortcut-header';
      
      const shortcutKey = document.createElement('div');
      shortcutKey.className = 'shortcut-key';
      // ショートカットキーの表示を調整（1-3のみ直接ショートカットがある）
      if (index <= 3) {
        shortcutKey.textContent = `Cmd+${index}`;
      } else {
        shortcutKey.textContent = `項目${index}`;
      }
      
      const titleContainer = document.createElement('div');
      titleContainer.className = 'shortcut-title';
      
      const titleLabel = document.createElement('label');
      titleLabel.className = 'label';
      titleLabel.textContent = '見出し';
      titleLabel.htmlFor = `title-${index}`;
      
      const titleInput = document.createElement('input');
      titleInput.type = 'text';
      titleInput.id = `title-${index}`;
      titleInput.placeholder = `テキスト ${index} の見出し`;
      titleInput.value = item.title || '';
      
      titleContainer.appendChild(titleLabel);
      titleContainer.appendChild(titleInput);
      
      shortcutHeader.appendChild(shortcutKey);
      shortcutHeader.appendChild(titleContainer);
      
      const contentLabel = document.createElement('label');
      contentLabel.className = 'label';
      contentLabel.textContent = 'ペーストするテキスト';
      contentLabel.htmlFor = `content-${index}`;
      
      const contentTextarea = document.createElement('textarea');
      contentTextarea.id = `content-${index}`;
      contentTextarea.placeholder = `ショートカットキーでペーストされるテキスト`;
      contentTextarea.value = item.content || '';
      
      const hint = document.createElement('div');
      hint.className = 'hint';
      
      if (index <= 3) {
        hint.textContent = `テキスト入力欄にフォーカスすると自動的にサジェスト表示されます。また、CMD+${index} で直接ペーストも可能です。`;
      } else {
        hint.textContent = 'テキスト入力欄にフォーカスすると自動的にサジェスト表示されます。';
      }
      
      shortcutGroup.appendChild(shortcutHeader);
      shortcutGroup.appendChild(contentLabel);
      shortcutGroup.appendChild(contentTextarea);
      shortcutGroup.appendChild(hint);
      
      container.appendChild(shortcutGroup);
    }
    
    // テキスト項目をローカルストレージに保存する補助関数
    function saveToLocalStorage(textItems) {
      return new Promise((resolve, reject) => {
        try {
          chrome.storage.local.set({ textItems }, () => {
            if (chrome.runtime.lastError) {
              console.error('ローカルストレージ保存エラー:', chrome.runtime.lastError);
              reject(chrome.runtime.lastError);
            } else {
              console.log('Text items saved to local storage');
              resolve();
            }
          });
        } catch (e) {
          console.error('ローカルストレージ保存例外:', e);
          reject(e);
        }
      });
    }
  
    // テキスト項目を同期ストレージに保存する補助関数
    function saveToSyncStorage(textItems) {
      return new Promise((resolve, reject) => {
        try {
          chrome.storage.sync.set({ textItems }, () => {
            if (chrome.runtime.lastError) {
              console.error('同期ストレージ保存エラー:', chrome.runtime.lastError);
              reject(chrome.runtime.lastError);
            } else {
              console.log('Text items saved to sync storage');
              resolve();
            }
          });
        } catch (e) {
          console.error('同期ストレージ保存例外:', e);
          reject(e);
        }
      });
    }
  
    // 保存ボタンの処理
    saveButton.addEventListener('click', () => {
      saveTextItems();
    });
    
    // テキスト項目を保存する関数
    function saveTextItems() {
      console.log('Save button clicked');
      const textItems = [];
      
      // 各テキストエリアの値を取得
      for (let i = 1; i <= shortcuts; i++) {
        const title = document.getElementById(`title-${i}`)?.value || '';
        const content = document.getElementById(`content-${i}`)?.value || '';
        
        if (title || content) {
          textItems.push({
            id: i,
            title: title,
            content: content
          });
        }
      }
      
      console.log('Saving text items:', textItems);
      
      // 両方のストレージに保存を試みる
      Promise.all([
        saveToSyncStorage(textItems).catch(err => {
          console.warn('同期ストレージに保存できませんでした、ローカルのみに保存します', err);
        }),
        saveToLocalStorage(textItems)
      ])
      .then(() => {
        showStatus('設定を保存しました！', true);
      })
      .catch(err => {
        console.error('保存エラー:', err);
        showStatus('一部の設定が保存できませんでした。もう一度試してください。', false);
      });
    }
  });