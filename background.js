/**
 * バックグラウンドスクリプト
 * コマンドの受け取りとタブの管理を担当
 */

// コマンド受信時の処理
chrome.commands.onCommand.addListener((command) => {
    console.log('Command received:', command);
    
    const match = command.match(/copy-text-(\d+)/);
    if (match) {
      const textIndex = match[1];
      // ストレージからテキストアイテムを取得
      chrome.storage.sync.get(['textItems'], (result) => {
        const textItems = result.textItems || [];
        const item = textItems.find(item => item.id === parseInt(textIndex));
        
        if (item && item.content) {
          // クリップボードにコピーしてから現在のタブにペースト
          navigator.clipboard.writeText(item.content).then(() => {
            console.log(`テキスト ${textIndex} をペーストします: ${item.content}`);
            
            // 現在アクティブなタブでペーストするためのスクリプトを実行
            executeInActiveTab(pasteTextFunction, [item.content]);
            
            // コピー成功の通知を表示
            chrome.action.setBadgeText({ text: textIndex });
            setTimeout(() => {
              chrome.action.setBadgeText({ text: '' });
            }, 1000);
          });
        }
      });
    }
  });
  
  // コンテンツスクリプト側からの通知を受け取る
  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    try {
      switch(request.action) {
        case "contentScriptLoaded":
          console.log("Content script loaded in tab", sender.tab?.id);
          sendResponse({status: "OK"});
          break;
        case "pasteText":
          if (!request.text) {
            sendResponse({success: false, error: "No text provided"});
            return false;
          }
          
          // より安全なクリップボード操作
          navigator.clipboard.writeText(request.text)
            .then(() => {
              executeInActiveTab(pasteTextFunction, [request.text]);
              sendResponse({success: true});
            })
            .catch(err => {
              console.error("クリップボード操作エラー:", err);
              sendResponse({success: false, error: err.message});
            });
          return true; // 非同期レスポンスを可能にする
        case "ping":
          sendResponse({status: "alive"});
          return true;
        default:
          console.warn("不明なアクション:", request.action);
          sendResponse({error: "Unknown action"});
          return false;
      }
    } catch (error) {
      console.error("メッセージ処理中にエラー:", error);
      sendResponse({error: error.message});
      return false;
    }
  });
  
  // ページが完全に読み込まれたらコンテンツスクリプトの状態を確認
  chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.status === 'complete' && tab.url && tab.url.startsWith('http')) {
      // タイムアウトを設定し、長時間の処理を防ぐ
      const timeoutId = setTimeout(() => {
        failedTabs.delete(tabId);
        console.warn(`タブ ${tabId} のコンテンツスクリプト注入がタイムアウトしました`);
      }, 10000);
  
      // より詳細なエラーハンドリング
      setTimeout(() => {
        try {
          chrome.tabs.sendMessage(tabId, {action: "ping"}, (response) => {
            clearTimeout(timeoutId);
  
            if (chrome.runtime.lastError) {
              console.error('ランタイムエラー:', chrome.runtime.lastError);
            }
  
            if (!response) {
              console.log(`タブ ${tabId} にコンテンツスクリプトが見つかりません`);
              failedTabs.add(tabId);
              
              // 安全な注入処理
              chrome.scripting.executeScript({
                target: { tabId: tabId },
                files: ['content.js']
              })
              .then(() => chrome.scripting.insertCSS({
                target: { tabId: tabId },
                files: ['suggestion.css']
              }))
              .then(() => {
                console.log(`タブ ${tabId} にコンテンツスクリプトとCSSを注入`);
                failedTabs.delete(tabId);
              })
              .catch(err => {
                console.error(`タブ ${tabId} への注入に失敗:`, err);
                failedTabs.delete(tabId);
              });
            }
          });
        } catch (error) {
          clearTimeout(timeoutId);
          console.error("コンテンツスクリプトチェック中にエラー:", error);
        }
      }, 5000);
    }
  });
  
  // アクティブなタブでスクリプトを実行するヘルパー関数
  function executeInActiveTab(func, args = []) {
    chrome.tabs.query({active: true, currentWindow: true}, (tabs) => {
      if (tabs.length > 0) {
        chrome.scripting.executeScript({
          target: {tabId: tabs[0].id},
          func: func,
          args: args
        }).catch(err => console.error('Script execution error:', err));
      }
    });
  }
  
  // ペースト実行用の関数（コンテンツスクリプトに注入される）
  function pasteTextFunction(text) {
    console.log('Pasting text from background script:', text);
    
    // 現在フォーカスが当たっている要素に挿入
    const activeElement = document.activeElement;
    
    if (activeElement) {
      try {
        // クリップボードからのペーストをシミュレート
        const dataTransfer = new DataTransfer();
        dataTransfer.setData('text/plain', text);
        
        const pasteEvent = new ClipboardEvent('paste', {
          bubbles: true,
          cancelable: true,
          clipboardData: dataTransfer
        });
        
        activeElement.dispatchEvent(pasteEvent);
        
        // 標準のペースト方法が失敗した場合に備えて直接入力も試みる
        if (activeElement.isContentEditable) {
          document.execCommand('insertText', false, text);
        } else if (activeElement.tagName === 'INPUT' || activeElement.tagName === 'TEXTAREA') {
          const start = activeElement.selectionStart || 0;
          const end = activeElement.selectionEnd || 0;
          const value = activeElement.value || '';
          
          activeElement.value = value.substring(0, start) + text + value.substring(end);
          activeElement.selectionStart = activeElement.selectionEnd = start + text.length;
          
          // 変更イベントを発火
          activeElement.dispatchEvent(new Event('input', { bubbles: true }));
          activeElement.dispatchEvent(new Event('change', { bubbles: true }));
        }
        
        return true;
      } catch (e) {
        console.error('Error pasting text:', e);
      }
    }
    
    return false;
  }