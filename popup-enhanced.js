class TabsOrganizerPopup {
  constructor() {
    this.tabs = [];
    this.filteredTabs = [];
    this.duplicateTabs = new Set();
    this.currentWindowId = null;
    this.windows = new Map();
    this.selectedTabIndex = -1; // For keyboard navigation
    this.sortMode = 'default'; // default, recent, alphabetical, domain
    this.init();
  }

  async init() {
    console.log('Popup initializing...');
    await this.loadTabs();
    this.calculateAndSetOptimalSize();
    this.bindEvents();
    this.renderTabs();
    console.log('Popup initialized with', this.tabs.length, 'tabs');
  }

  async loadTabs() {
    try {
      // Get current window
      const currentWindow = await chrome.windows.getCurrent();
      this.currentWindowId = currentWindow.id;

      // Get all windows including app windows (PWAs)
      const allWindows = await chrome.windows.getAll({ populate: false, windowTypes: ['normal', 'app', 'popup'] });
      this.windows.clear();
      allWindows.forEach(window => {
        this.windows.set(window.id, window);
      });

      // Get all tabs from all windows including app windows
      const allTabs = await chrome.tabs.query({ windowType: 'normal' });
      const appTabs = await chrome.tabs.query({ windowType: 'app' });
      const popupTabs = await chrome.tabs.query({ windowType: 'popup' });
      
      // Combine all tabs
      const combinedTabs = [...allTabs, ...appTabs, ...popupTabs];
      
      // Sort tabs: current window first, then by window ID
      this.tabs = combinedTabs.sort((a, b) => {
        if (a.windowId === this.currentWindowId && b.windowId !== this.currentWindowId) {
          return -1;
        }
        if (b.windowId === this.currentWindowId && a.windowId !== this.currentWindowId) {
          return 1;
        }
        return a.windowId - b.windowId || a.index - b.index;
      });

      this.filteredTabs = [...this.tabs];
      this.detectDuplicates();
      console.log('Loaded', this.tabs.length, 'tabs, found', this.duplicateTabs.size, 'duplicates');
    } catch (error) {
      console.error('Error loading tabs:', error);
    }
  }

  calculateAndSetOptimalSize() {
    const fixedHeights = {
      header: 36,
      search: 40,
      footer: 28,
      padding: 20,
      windowHeader: 24
    };

    const tabDimensions = {
      width: 140, // Fixed smaller width like original design
      height: 24,
      gap: 3
    };

    // Group tabs by window to calculate layout
    const windowGroups = this.groupTabsByWindow();
    let totalRequiredHeight = fixedHeights.header + fixedHeights.search + fixedHeights.footer + fixedHeights.padding;
    let maxRequiredWidth = 800;

    // Calculate optimal layout ensuring tabs don't get cut off
    windowGroups.forEach((tabs, windowId) => {
      // Calculate columns based on available space vs fixed tab width
      const availableWidth = 1350; // Leave margin for safety
      const maxPossibleColumns = Math.floor(availableWidth / (tabDimensions.width + tabDimensions.gap));
      const optimalColumns = Math.min(maxPossibleColumns, Math.max(6, Math.ceil(tabs.length / 8))); // 6-max columns, up to 8 rows
      const rows = Math.ceil(tabs.length / optimalColumns);
      
      totalRequiredHeight += fixedHeights.windowHeader;
      totalRequiredHeight += (rows * tabDimensions.height) + ((rows - 1) * tabDimensions.gap) + 12;
      
      // Calculate actual needed width based on columns used
      const windowWidth = (optimalColumns * tabDimensions.width) + ((optimalColumns - 1) * tabDimensions.gap) + 40;
      maxRequiredWidth = Math.max(maxRequiredWidth, windowWidth);
    });

    // Ensure we don't exceed Chrome's limits and tabs don't get cut
    const maxWidth = Math.min(maxRequiredWidth + 50, 1400); // Add padding to prevent cutoff
    const maxHeight = Math.min(totalRequiredHeight, 800);

    // Apply the calculated size
    document.body.style.width = maxWidth + 'px';
    document.body.style.height = maxHeight + 'px';
    document.body.style.minWidth = maxWidth + 'px';
    document.body.style.minHeight = maxHeight + 'px';
    document.documentElement.style.width = maxWidth + 'px';
    document.documentElement.style.height = maxHeight + 'px';

    console.log(`Set popup size to: ${maxWidth}x${maxHeight} for ${windowGroups.size} windows`);
  }

  detectDuplicates() {
    const urlGroups = new Map();
    this.duplicateTabs.clear();

    // Group tabs by normalized URL
    this.tabs.forEach(tab => {
      const url = this.normalizeUrl(tab.url);
      if (!urlGroups.has(url)) {
        urlGroups.set(url, []);
      }
      urlGroups.get(url).push(tab.id);
    });

    // Mark tabs as duplicates if there are multiple tabs with the same URL
    urlGroups.forEach((tabIds, url) => {
      if (tabIds.length > 1) {
        tabIds.forEach(tabId => this.duplicateTabs.add(tabId));
      }
    });
  }

  normalizeUrl(url) {
    try {
      const urlObj = new URL(url);
      // Remove common tracking parameters and fragments
      const cleanUrl = `${urlObj.protocol}//${urlObj.hostname}${urlObj.pathname}`;
      return cleanUrl.toLowerCase().replace(/\/$/, ''); // Remove trailing slash
    } catch (error) {
      return url.toLowerCase();
    }
  }

  bindEvents() {
    const searchInput = document.getElementById('searchInput');

    searchInput.addEventListener('input', (e) => {
      this.filterTabs(e.target.value);
    });

    // Focus search input on open
    setTimeout(() => searchInput.focus(), 100);

    // Keyboard navigation and shortcuts
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        window.close();
      } else if (e.key === 'Tab' && e.ctrlKey) {
        e.preventDefault();
        this.cycleWindows();
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        this.navigateTabs(e.key === 'ArrowDown' ? 1 : -1);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        this.navigateColumns(e.key === 'ArrowRight' ? 1 : -1);
      } else if (e.key === 'Enter' && this.selectedTabIndex >= 0) {
        e.preventDefault();
        const tab = this.filteredTabs[this.selectedTabIndex];
        if (tab) this.switchToTab(tab.id);
      } else if (e.key === 'Delete' && this.selectedTabIndex >= 0) {
        e.preventDefault();
        const tab = this.filteredTabs[this.selectedTabIndex];
        if (tab) this.closeTab(tab.id, e);
      }
    });

    // Handle quick search shortcuts
    searchInput.addEventListener('keyup', (e) => {
      const value = e.target.value.toLowerCase();
      if (value === 'dupes') {
        this.showOnlyDuplicates();
        e.target.value = '';
      } else if (value === 'active') {
        this.showOnlyActive();
        e.target.value = '';
      }
    });
  }

  filterTabs(searchTerm) {
    const term = searchTerm.toLowerCase().trim();
    
    if (!term) {
      this.filteredTabs = [...this.tabs];
    } else {
      this.filteredTabs = this.tabs.filter(tab => {
        const title = tab.title.toLowerCase();
        const url = tab.url.toLowerCase();
        return title.includes(term) || url.includes(term);
      });
    }
    
    // Recalculate size for filtered results
    this.calculateAndSetOptimalSize();
    this.renderTabs();
  }

  groupTabsByWindow() {
    const windowGroups = new Map();
    
    this.filteredTabs.forEach(tab => {
      if (!windowGroups.has(tab.windowId)) {
        windowGroups.set(tab.windowId, []);
      }
      windowGroups.get(tab.windowId).push(tab);
    });

    return windowGroups;
  }

  renderTabs() {
    const tabsContent = document.getElementById('tabsContent');
    const tabCount = document.getElementById('tabCount');
    const duplicateCount = document.getElementById('duplicateCount');
    
    if (this.filteredTabs.length === 0) {
      tabsContent.innerHTML = '<div class="no-results">No tabs found</div>';
    } else {
      const windowGroups = this.groupTabsByWindow();
      let html = '';
      
      // Sort windows: current window first
      const sortedWindows = Array.from(windowGroups.keys()).sort((a, b) => {
        if (a === this.currentWindowId && b !== this.currentWindowId) return -1;
        if (b === this.currentWindowId && a !== this.currentWindowId) return 1;
        return a - b;
      });

      sortedWindows.forEach(windowId => {
        const tabs = windowGroups.get(windowId);
        const window = this.windows.get(windowId);
        const isCurrentWindow = windowId === this.currentWindowId;
        const duplicatesInWindow = tabs.filter(tab => this.duplicateTabs.has(tab.id)).length;
        
        // Determine window type
        let windowType = 'Window';
        if (window && window.type === 'app') {
          windowType = 'PWA';
        } else if (window && window.type === 'popup') {
          windowType = 'Popup';
        }

        // Calculate optimal columns that won't cause cutoff
        const availableWidth = 1350; // Conservative estimate
        const tabWidth = 140;
        const maxPossibleColumns = Math.floor(availableWidth / (tabWidth + 3)); // 3px gap
        const optimalColumns = Math.min(maxPossibleColumns, Math.max(6, Math.ceil(tabs.length / 8)));
        
        html += `
          <div class="window-group">
            <div class="window-header" data-window-id="${windowId}">
              <div class="window-title">
                <span class="window-icon">${isCurrentWindow ? '●' : '○'}</span>
                <span>${windowType} ${windowId}${isCurrentWindow ? ' (Current)' : ''}</span>
              </div>
              <div class="window-stats">
                ${tabs.length} tabs${duplicatesInWindow > 0 ? `, ${duplicatesInWindow} dups` : ''}
              </div>
            </div>
            <div class="tabs-columns" style="grid-template-columns: repeat(${optimalColumns}, 1fr);">
              ${this.renderTabsInColumns(tabs, optimalColumns)}
            </div>
          </div>
        `;
      });

      tabsContent.innerHTML = html;

      // Bind click events
      tabsContent.querySelectorAll('.tab-item').forEach((item, index) => {
        const tabId = parseInt(item.dataset.tabId);
        
        // Regular click
        item.addEventListener('click', () => this.switchToTab(tabId));
        
        // Middle-click to close
        item.addEventListener('mousedown', (e) => {
          if (e.button === 1) { // Middle mouse button
            e.preventDefault();
            this.closeTab(tabId, e);
          }
        });
        
        // Keyboard selection highlight
        item.addEventListener('mouseenter', () => {
          this.selectedTabIndex = this.filteredTabs.findIndex(tab => tab.id === tabId);
          this.updateTabSelection();
        });
      });

      // Bind window header events
      tabsContent.querySelectorAll('.window-header').forEach(header => {
        const windowId = parseInt(header.dataset.windowId);
        
        // Double-click to focus window
        header.addEventListener('dblclick', () => {
          chrome.windows.update(windowId, { focused: true });
          window.close();
        });
        
        // Right-click context menu
        header.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          if (confirm(`Close all tabs in this window?`)) {
            this.closeAllTabsInWindow(windowId);
          }
        });
      });

      tabsContent.querySelectorAll('.tab-close').forEach(btn => {
        const tabId = parseInt(btn.dataset.tabId);
        btn.addEventListener('click', (e) => this.closeTab(tabId, e));
      });
    }

    // Update counts
    const total = this.tabs.length;
    const filtered = this.filteredTabs.length;
    const duplicates = this.duplicateTabs.size;
    
    if (filtered === total) {
      tabCount.textContent = `${total} tab${total !== 1 ? 's' : ''}`;
    } else {
      tabCount.textContent = `${filtered} of ${total} tab${total !== 1 ? 's' : ''}`;
    }

    // Update duplicate count with close button
    if (duplicates > 0) {
      const duplicateGroups = this.countDuplicateGroups();
      duplicateCount.innerHTML = `
        <span>${duplicates} duplicates (${duplicateGroups} groups)</span>
        <button class="close-duplicates-btn" title="Close all duplicate tabs">×${duplicates}</button>
      `;
      
      // Bind close duplicates button
      duplicateCount.querySelector('.close-duplicates-btn').addEventListener('click', () => {
        this.closeAllDuplicates();
      });
    } else {
      duplicateCount.textContent = '';
    }
  }

  renderTabsInColumns(tabs, columnsCount) {
    const itemsPerColumn = Math.ceil(tabs.length / columnsCount);
    let columns = '';

    for (let col = 0; col < columnsCount; col++) {
      const startIndex = col * itemsPerColumn;
      const endIndex = Math.min(startIndex + itemsPerColumn, tabs.length);
      const columnTabs = tabs.slice(startIndex, endIndex);

      columns += `
        <div class="tabs-column">
          ${columnTabs.map(tab => this.renderTab(tab)).join('')}
        </div>
      `;
    }

    return columns;
  }

  renderTab(tab) {
    const isDuplicate = this.duplicateTabs.has(tab.id);
    const isSelected = this.filteredTabs.indexOf(tab) === this.selectedTabIndex;
    const classes = ['tab-item'];
    if (tab.active) classes.push('active');
    if (isDuplicate) classes.push('duplicate');
    if (isSelected) classes.push('selected');

    // Enhanced tooltip with more info
    const lastAccessed = tab.lastAccessed ? new Date(tab.lastAccessed).toLocaleString() : 'Unknown';
    const tooltip = `${this.escapeHtml(tab.title)}\n${this.escapeHtml(tab.url)}\nWindow: ${tab.windowId}\nLast accessed: ${lastAccessed}`;

    // Visual indicators
    let indicators = '';
    if (tab.mutedInfo && tab.mutedInfo.muted) {
      indicators += '<span class="tab-indicator muted" title="Muted">🔇</span>';
    }
    if (tab.status === 'loading') {
      indicators += '<span class="tab-indicator loading" title="Loading">⟳</span>';
    }

    return `
      <div class="${classes.join(' ')}" data-tab-id="${tab.id}" title="${tooltip}">
        <img class="tab-favicon" src="${this.getFaviconUrl(tab)}" alt="" onerror="this.style.display='none'">
        <div class="tab-info">
          <div class="tab-title">${this.escapeHtml(tab.title)}${indicators}</div>
          <div class="tab-url">${this.escapeHtml(this.formatUrl(tab.url))}</div>
        </div>
        <button class="tab-close" data-tab-id="${tab.id}" title="Close tab">×</button>
      </div>
    `;
  }

  async switchToTab(tabId) {
    try {
      await chrome.tabs.update(tabId, { active: true });
      const tab = this.tabs.find(t => t.id === tabId);
      if (tab && tab.windowId !== this.currentWindowId) {
        await chrome.windows.update(tab.windowId, { focused: true });
      }
      window.close();
    } catch (error) {
      console.error('Error switching to tab:', error);
    }
  }

  async closeTab(tabId, event) {
    event.stopPropagation();
    try {
      await chrome.tabs.remove(tabId);
      this.tabs = this.tabs.filter(tab => tab.id !== tabId);
      this.detectDuplicates();
      this.filterTabs(document.getElementById('searchInput').value);
    } catch (error) {
      console.error('Error closing tab:', error);
    }
  }

  getFaviconUrl(tab) {
    if (tab.favIconUrl && !tab.favIconUrl.startsWith('chrome://')) {
      return tab.favIconUrl;
    }
    
    // Default favicon for different protocols
    if (tab.url.startsWith('chrome://')) {
      return 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="%234285f4"><path d="M12,2A10,10 0 0,0 2,12A10,10 0 0,0 12,22A10,10 0 0,0 22,12A10,10 0 0,0 12,2Z"/></svg>';
    }
    
    if (tab.url.startsWith('file://')) {
      return 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="%23666"><path d="M14,2H6A2,2 0 0,0 4,4V20A2,2 0 0,0 6,22H18A2,2 0 0,0 20,20V8L14,2M18,20H6V4H13V9H18V20Z"/></svg>';
    }
    
    return 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="%23666"><path d="M16.36,14C16.44,13.34 16.5,12.68 16.5,12C16.5,11.32 16.44,10.66 16.36,10H19.74C19.9,10.64 20,11.31 20,12C20,12.69 19.9,13.36 19.74,14M14.59,19.56C15.19,18.45 15.65,17.25 15.97,16H18.92C17.96,17.65 16.43,18.93 14.59,19.56M14.34,14H9.66C9.56,13.34 9.5,12.68 9.5,12C9.5,11.32 9.56,10.65 9.66,10H14.34C14.43,10.65 14.5,11.32 14.5,12C14.5,12.68 14.43,13.34 14.34,14M12,19.96C11.17,18.76 10.5,17.43 10.09,16H13.91C13.5,17.43 12.83,18.76 12,19.96M8,8H5.08C6.03,6.34 7.57,5.06 9.4,4.44C8.8,5.55 8.35,6.75 8,8M5.08,16H8C8.35,17.25 8.8,18.45 9.4,19.56C7.57,18.93 6.03,17.65 5.08,16M4.26,14C4.1,13.36 4,12.69 4,12C4,11.31 4.1,10.64 4.26,10H7.64C7.56,10.66 7.5,11.32 7.5,12C7.5,12.68 7.56,13.34 7.64,14M12,4.03C12.83,5.23 13.5,6.57 13.91,8H10.09C10.5,6.57 11.17,5.23 12,4.03M18.92,8H15.97C15.65,6.75 15.19,5.55 14.59,4.44C16.43,5.07 17.96,6.34 18.92,8M12,2C6.47,2 2,6.5 2,12A10,10 0 0,0 12,22A10,10 0 0,0 22,12A10,10 0 0,0 12,2Z"/></svg>';
  }

  formatUrl(url) {
    try {
      const urlObj = new URL(url);
      return urlObj.hostname + urlObj.pathname;
    } catch {
      return url;
    }
  }

  escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  countDuplicateGroups() {
    const urlGroups = new Map();
    let groups = 0;

    this.tabs.forEach(tab => {
      if (this.duplicateTabs.has(tab.id)) {
        const url = this.normalizeUrl(tab.url);
        if (!urlGroups.has(url)) {
          urlGroups.set(url, true);
          groups++;
        }
      }
    });

    return groups;
  }

  // Keyboard navigation methods
  navigateTabs(direction) {
    if (this.filteredTabs.length === 0) return;
    
    this.selectedTabIndex = Math.max(0, Math.min(this.filteredTabs.length - 1, 
      this.selectedTabIndex + direction));
    this.updateTabSelection();
  }

  navigateColumns(direction) {
    // Navigate horizontally in the grid
    const columns = Math.floor(1350 / 143); // Approximate columns
    this.selectedTabIndex = Math.max(0, Math.min(this.filteredTabs.length - 1,
      this.selectedTabIndex + (direction * Math.ceil(this.filteredTabs.length / columns))));
    this.updateTabSelection();
  }

  cycleWindows() {
    const windowIds = Array.from(new Set(this.tabs.map(tab => tab.windowId)));
    const currentIndex = windowIds.indexOf(this.currentWindowId);
    const nextIndex = (currentIndex + 1) % windowIds.length;
    const nextWindowId = windowIds[nextIndex];
    
    chrome.windows.update(nextWindowId, { focused: true });
    window.close();
  }

  updateTabSelection() {
    // Update visual selection
    document.querySelectorAll('.tab-item').forEach((item, index) => {
      const tabId = parseInt(item.dataset.tabId);
      const tabIndex = this.filteredTabs.findIndex(tab => tab.id === tabId);
      item.classList.toggle('selected', tabIndex === this.selectedTabIndex);
    });
  }

  // Quick search methods
  showOnlyDuplicates() {
    this.filteredTabs = this.tabs.filter(tab => this.duplicateTabs.has(tab.id));
    this.renderTabs();
  }

  showOnlyActive() {
    this.filteredTabs = this.tabs.filter(tab => tab.active);
    this.renderTabs();
  }

  // Enhanced close methods
  async closeAllDuplicates() {
    if (!confirm(`Close all ${this.duplicateTabs.size} duplicate tabs?`)) return;
    
    // Keep one tab from each duplicate group (the first one found)
    const urlGroups = new Map();
    const tabsToClose = [];
    
    this.tabs.forEach(tab => {
      if (this.duplicateTabs.has(tab.id)) {
        const url = this.normalizeUrl(tab.url);
        if (urlGroups.has(url)) {
          tabsToClose.push(tab.id);
        } else {
          urlGroups.set(url, tab.id);
        }
      }
    });

    try {
      await chrome.tabs.remove(tabsToClose);
      await this.loadTabs();
      this.calculateAndSetOptimalSize();
      this.renderTabs();
    } catch (error) {
      console.error('Error closing duplicate tabs:', error);
    }
  }

  async closeAllTabsInWindow(windowId) {
    const tabsInWindow = this.tabs.filter(tab => tab.windowId === windowId).map(tab => tab.id);
    try {
      await chrome.tabs.remove(tabsInWindow);
      await this.loadTabs();
      this.calculateAndSetOptimalSize();
      this.renderTabs();
    } catch (error) {
      console.error('Error closing tabs in window:', error);
    }
  }
}

// Initialize the popup when it opens
document.addEventListener('DOMContentLoaded', () => {
  console.log('DOM loaded, initializing popup...');
  new TabsOrganizerPopup();
});