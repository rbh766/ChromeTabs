// Background script for the Tabs Organizer extension

chrome.runtime.onInstalled.addListener(() => {
  console.log('Tabs Organizer extension installed - version check');
  console.log('Chrome version:', navigator.userAgent);
  console.log('Extension context:', chrome.runtime.getURL(''));
  
  // Create context menu
  chrome.contextMenus.create({
    id: 'organize-tabs',
    title: 'Organize Tabs',
    contexts: ['page']
  });
});

// Helper function to check if we can inject content scripts
function canInjectContentScript(url) {
  if (!url) return false;
  
  const restrictedProtocols = [
    'chrome:', 'chrome-extension:', 'moz-extension:', 
    'edge:', 'about:', 'data:', 'file:'
  ];
  
  const restrictedUrls = [
    'chrome://newtab/', 'about:blank', 'about:newtab'
  ];
  
  // Check restricted protocols
  for (const protocol of restrictedProtocols) {
    if (url.startsWith(protocol)) {
      return false;
    }
  }
  
  // Check restricted URLs
  for (const restrictedUrl of restrictedUrls) {
    if (url.includes(restrictedUrl)) {
      return false;
    }
  }
  
  return true;
}

// Handle extension icon click
chrome.action.onClicked.addListener(async (tab) => {
  console.log('Extension icon clicked!');
  console.log('Current tab:', tab.url, 'ID:', tab.id);
  console.log('Tab permissions check...');

  // Check if we can inject content scripts on this tab
  if (!canInjectContentScript(tab.url)) {
    console.log('Extension cannot work on this page type:', tab.url);
    return;
  }

  console.log('Page type is supported, attempting message send...');

  try {
    console.log('Sending message to tab:', tab.id);
    await chrome.tabs.sendMessage(tab.id, { action: 'toggleOverlay' });
    console.log('Message sent successfully to existing content script');
  } catch (error) {
    console.log('Content script not found, error:', error.message);
    console.log('Attempting to inject content script...');
    
    try {
      console.log('Injecting content.js...');
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['content.js']
      });
      
      console.log('Injecting overlay.css...');
      await chrome.scripting.insertCSS({
        target: { tabId: tab.id },
        files: ['overlay.css']
      });
      
      console.log('Scripts injected, waiting and retrying message...');
      
      // Wait a moment and try again
      setTimeout(async () => {
        try {
          console.log('Retry: Sending message to tab:', tab.id);
          await chrome.tabs.sendMessage(tab.id, { action: 'toggleOverlay' });
          console.log('Retry successful!');
        } catch (retryError) {
          console.log('Retry failed:', retryError.message);
        }
      }, 200);
    } catch (injectionError) {
      console.log('Script injection failed:', injectionError.message);
      console.log('This might be due to enterprise policies or permissions');
    }
  }
});

// Handle messages from content script
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'getTabs') {
    // Get all tabs and send back to content script
    chrome.tabs.query({}, (tabs) => {
      // Sort tabs: current window first, then by window ID
      const currentWindowId = sender.tab.windowId;
      const sortedTabs = tabs.sort((a, b) => {
        if (a.windowId === currentWindowId && b.windowId !== currentWindowId) {
          return -1;
        }
        if (b.windowId === currentWindowId && a.windowId !== currentWindowId) {
          return 1;
        }
        return a.windowId - b.windowId || a.index - b.index;
      });
      
      sendResponse({ tabs: sortedTabs });
    });
    return true; // Keep message channel open for async response
  }
  
  if (request.action === 'switchToTab') {
    chrome.tabs.update(request.tabId, { active: true }, (tab) => {
      if (tab && tab.windowId !== sender.tab.windowId) {
        chrome.windows.update(tab.windowId, { focused: true });
      }
    });
  }
  
  if (request.action === 'closeTab') {
    chrome.tabs.remove(request.tabId);
  }
});

// Context menu click handler
chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === 'organize-tabs') {
    // Check if we can inject content scripts on this tab
    if (!canInjectContentScript(tab.url)) {
      console.log('Cannot use extension on this page:', tab.url);
      return;
    }

    try {
      await chrome.tabs.sendMessage(tab.id, { action: 'toggleOverlay' });
    } catch (error) {
      console.log('Content script not available on this page');
    }
  }
});