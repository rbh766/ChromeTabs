class TabsOverlay {
  constructor() {
    console.log('TabsOverlay constructor called');
    this.overlay = null;
    this.tabs = [];
    this.filteredTabs = [];
    this.duplicateTabs = new Set();
    this.isVisible = false;
    
    // Listen for messages from background script
    chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
      console.log('Content script received message:', request);
      if (request.action === 'toggleOverlay') {
        console.log('Toggling overlay...');
        this.toggleOverlay();
      }
    });
    
    console.log('TabsOverlay initialized successfully');
  }

  async toggleOverlay() {
    console.log('toggleOverlay called, current state:', this.isVisible);
    if (this.isVisible) {
      this.hideOverlay();
    } else {
      await this.showOverlay();
    }
  }

  async showOverlay() {
    console.log('showOverlay called');
    if (this.overlay) {
      this.overlay.remove();
    }

    // Load tabs data
    console.log('Loading tabs...');
    await this.loadTabs();
    
    // Create overlay
    console.log('Creating overlay with', this.tabs.length, 'tabs');
    this.createOverlay();
    this.isVisible = true;

    // Add event listeners
    this.bindEvents();
    
    // Focus search input
    const searchInput = this.overlay.querySelector('#searchInput');
    if (searchInput) {
      setTimeout(() => searchInput.focus(), 100);
    }
    
    console.log('Overlay shown successfully');
  }

  hideOverlay() {
    if (this.overlay) {
      this.overlay.remove();
      this.overlay = null;
    }
    this.isVisible = false;
  }

  async loadTabs() {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage({ action: 'getTabs' }, (response) => {
        if (response && response.tabs) {
          this.tabs = response.tabs;
          this.filteredTabs = [...this.tabs];
          this.detectDuplicates();
        } else {
          this.tabs = [];
          this.filteredTabs = [];
        }
        resolve();
      });
    });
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
    
    console.log('Duplicate detection:', {
      totalTabs: this.tabs.length,
      duplicateTabIds: Array.from(this.duplicateTabs),
      duplicateGroups: urlGroups.size
    });
  }

  normalizeUrl(url) {
    try {
      const urlObj = new URL(url);
      // Remove common tracking parameters and fragments
      const cleanUrl = `${urlObj.protocol}//${urlObj.hostname}${urlObj.pathname}`;
      return cleanUrl.toLowerCase().replace(/\/$/, ''); // Remove trailing slash
    } catch (error) {
      console.warn('Error normalizing URL:', url, error);
      return url.toLowerCase();
    }
  }

  createOverlay() {
    this.overlay = document.createElement('div');
    this.overlay.className = 'tabs-organizer-overlay';
    
    this.overlay.innerHTML = `
      <div class="tabs-organizer-container">
        <div class="tabs-organizer-header">
          <h2>Tabs</h2>
          <button class="tabs-organizer-close">×</button>
        </div>
        
        <div class="tabs-organizer-search">
          <input type="text" id="searchInput" placeholder="Search tabs..." />
        </div>
        
        <div class="tabs-organizer-content">
          <div class="tabs-organizer-columns" id="tabsColumns">
            ${this.renderTabsInColumns()}
          </div>
        </div>
        
        <div class="tabs-organizer-footer">
          <div class="tab-count" id="tabCount">${this.tabs.length} tabs</div>
          <div class="duplicate-count" id="duplicateCount">${this.getDuplicateCountText()}</div>
        </div>
      </div>
    `;

    document.body.appendChild(this.overlay);
  }

  renderTabsInColumns() {
    const columnsCount = 3;
    const itemsPerColumn = Math.ceil(this.filteredTabs.length / columnsCount);
    let columns = '';

    for (let col = 0; col < columnsCount; col++) {
      const startIndex = col * itemsPerColumn;
      const endIndex = Math.min(startIndex + itemsPerColumn, this.filteredTabs.length);
      const columnTabs = this.filteredTabs.slice(startIndex, endIndex);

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
    const classes = ['tab-item'];
    if (tab.active) classes.push('active');
    if (isDuplicate) classes.push('duplicate');

    console.log(`Tab ${tab.id}: ${tab.title} - isDuplicate: ${isDuplicate}`);

    return `
      <div class="${classes.join(' ')}" data-tab-id="${tab.id}">
        <img class="tab-favicon" src="${this.getFaviconUrl(tab)}" alt="" />
        <div class="tab-info">
          <div class="tab-title">${this.escapeHtml(tab.title)}</div>
          <div class="tab-url">${this.escapeHtml(this.formatUrl(tab.url))}</div>
        </div>
        <button class="tab-close" data-tab-id="${tab.id}">×</button>
      </div>
    `;
  }

  bindEvents() {
    const searchInput = this.overlay.querySelector('#searchInput');
    const closeBtn = this.overlay.querySelector('.tabs-organizer-close');
    const tabsColumns = this.overlay.querySelector('#tabsColumns');

    // Search functionality
    searchInput.addEventListener('input', (e) => {
      this.filterTabs(e.target.value);
    });

    // Close button
    closeBtn.addEventListener('click', () => {
      this.hideOverlay();
    });

    // Click outside to close
    this.overlay.addEventListener('click', (e) => {
      if (e.target === this.overlay) {
        this.hideOverlay();
      }
    });

    // Keyboard shortcuts
    document.addEventListener('keydown', (e) => {
      if (this.isVisible && e.key === 'Escape') {
        this.hideOverlay();
      }
    });

    // Tab interactions
    tabsColumns.addEventListener('click', (e) => {
      const tabItem = e.target.closest('.tab-item');
      const closeBtn = e.target.closest('.tab-close');

      if (closeBtn) {
        e.stopPropagation();
        const tabId = parseInt(closeBtn.dataset.tabId);
        this.closeTab(tabId);
      } else if (tabItem) {
        const tabId = parseInt(tabItem.dataset.tabId);
        this.switchToTab(tabId);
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
    
    this.updateTabsDisplay();
  }

  updateTabsDisplay() {
    const tabsColumns = this.overlay.querySelector('#tabsColumns');
    const tabCount = this.overlay.querySelector('#tabCount');
    const duplicateCount = this.overlay.querySelector('#duplicateCount');

    tabsColumns.innerHTML = this.renderTabsInColumns();

    // Update counts
    const total = this.tabs.length;
    const filtered = this.filteredTabs.length;
    
    if (filtered === total) {
      tabCount.textContent = `${total} tab${total !== 1 ? 's' : ''}`;
    } else {
      tabCount.textContent = `${filtered} of ${total} tab${total !== 1 ? 's' : ''}`;
    }

    duplicateCount.textContent = this.getDuplicateCountText();
  }

  switchToTab(tabId) {
    chrome.runtime.sendMessage({ action: 'switchToTab', tabId: tabId });
    this.hideOverlay();
  }

  async closeTab(tabId) {
    chrome.runtime.sendMessage({ action: 'closeTab', tabId: tabId });
    
    // Update local tabs array
    this.tabs = this.tabs.filter(tab => tab.id !== tabId);
    this.detectDuplicates();
    this.filterTabs(this.overlay.querySelector('#searchInput').value);
  }

  getFaviconUrl(tab) {
    if (tab.favIconUrl && !tab.favIconUrl.startsWith('chrome://')) {
      return tab.favIconUrl;
    }
    
    // Default favicon for different protocols
    if (tab.url.startsWith('chrome://')) {
      return 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="%234285f4"><path d="M12,2A10,10 0 0,0 2,12A10,10 0 0,0 12,22A10,10 0 0,0 22,12A10,10 0 0,0 12,2Z"/></svg>';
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

  getDuplicateCountText() {
    const duplicates = this.duplicateTabs.size;
    if (duplicates > 0) {
      const groups = this.countDuplicateGroups();
      return `${duplicates} duplicates (${groups} groups)`;
    }
    return '';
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
}

// Initialize the overlay when content script loads
console.log('Content script loading...');
try {
  const tabsOverlay = new TabsOverlay();
  console.log('TabsOverlay instance created successfully');
} catch (error) {
  console.error('Error creating TabsOverlay:', error);
}