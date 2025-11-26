document.addEventListener('DOMContentLoaded', () => {
    // --- VIEW MANAGEMENT ---
    const navLinks = document.querySelectorAll('.nav-link');
    const views = document.querySelectorAll('.view');
    
    navLinks.forEach(link => {
        link.addEventListener('click', (e) => {
            e.preventDefault();
            navLinks.forEach(l => l.classList.remove('active'));
            link.classList.add('active');
            
            const targetViewId = link.dataset.view;
            views.forEach(view => {
                view.style.display = view.id === targetViewId ? 'block' : 'none';
            });
        });
    });

    // --- MAIN CONTROLLER ---
    const connectBtn = document.getElementById('connect-btn');
    const backendUrlInput = document.getElementById('backend-url-input');
    const chargeboxIdInput = document.getElementById('chargebox-id-input');
    const connectorsContainer = document.getElementById('connectors-container');
    const statusBanner = document.querySelector('.connection-status-banner');

    // Quản lý danh sách các trạm đang mô phỏng
    const activeSimulators = new Map();

    connectBtn.addEventListener('click', () => {
        const backendUrl = backendUrlInput.value.trim();
        const chargeboxId = chargeboxIdInput.value.trim();

        if (!backendUrl || !chargeboxId) {
            alert('Vui lòng nhập đầy đủ Backend URL và Chargebox ID.');
            return;
        }

        // Kiểm tra xem ID này đã chạy chưa
        if (activeSimulators.has(chargeboxId)) {
            alert(`Trạm sạc với ID "${chargeboxId}" đang hoạt động!`);
            return;
        }

        // Xóa thông báo placeholder (nếu là trạm đầu tiên)
        if (activeSimulators.size === 0) {
            connectorsContainer.innerHTML = '';
        }

        // Hiển thị thông báo đang kết nối
        statusBanner.style.display = 'block';
        statusBanner.className = 'connection-status-banner';
        statusBanner.textContent = `Đang khởi tạo trạm ${chargeboxId}...`;

        // Khởi tạo trạm mới
        const newSimulator = new ChargePointStatus(chargeboxId, backendUrl, connectorsContainer);
        
        // Callback khi trạm kết nối thành công/thất bại để cập nhật banner
        newSimulator.onConnectionStatus = (status) => {
            if (status === 'Connected') {
                statusBanner.classList.add('success');
                statusBanner.textContent = `Đã thêm trạm ${chargeboxId} thành công.`;
            } else if (status === 'Error') {
                statusBanner.classList.add('error');
                statusBanner.textContent = `Lỗi kết nối tới trạm ${chargeboxId}.`;
            }
        };

        // Callback khi người dùng tắt trạm
        newSimulator.onDestroy = (id) => {
            activeSimulators.delete(id);
            if (activeSimulators.size === 0) {
                connectorsContainer.innerHTML = `
                    <div class="connector-placeholder">
                        Hiện chưa có trạm nào kết nối. Vui lòng thêm trạm ở tab 'OCPP 1.6 Connection'.
                    </div>
                `;
            }
        };

        // Lưu vào danh sách quản lý
        activeSimulators.set(chargeboxId, newSimulator);

        // Tự động chuyển về tab Status để người dùng thấy trạm mới
        setTimeout(() => {
            document.querySelector('[data-view="status-view"]').click();
        }, 500);
    });

    // --- CHARGE POINT CLASS ---
    class ChargePointStatus {
        constructor(id, backendUrl, container) {
            this.id = id;
            this.backendUrl = backendUrl;
            this.container = container;
            
            // State riêng biệt cho từng trạm
            this.websocket = null;
            this.transactionId = null;
            this.meterValue = 0;
            this.meterValueIntervalId = null;
            this.isPluggedIn = false;
            this.isEvReady = false;

            this.configuration = {
                'HeartbeatInterval': '60',
                'ConnectionTimeOut': '120',
                'SupportedFeatureProfiles': 'Core,RemoteTrigger,Configuration',
                'ChargeProfileMaxStackLevel': '10',
                'AllowOfflineTxForUnknownId': 'false'
            };

            // Callbacks
            this.onDestroy = null;
            this.onConnectionStatus = null;
            
            this.createElement();
            this.cacheDOMElements();
            this.addEventListeners();
            this.connect(); // Bắt đầu kết nối ngay lập tức
        }

        connect() {
            const fullUrl = `${this.backendUrl}/${this.id}`;
            this.updateStatusUI('Offline');
            
            try {
                this.websocket = new WebSocket(fullUrl);

                this.websocket.onopen = () => {
                    console.log(`[${this.id}] Connected`);
                    this.updateStatusUI('Available');
                    this.sendRequest("BootNotification", { chargePointVendor: "MicroOcppUI", chargePointModel: "WebSim" });
                    if (this.onConnectionStatus) this.onConnectionStatus('Connected');
                };

                this.websocket.onmessage = (event) => {
                    const message = JSON.parse(event.data);
                    this.handleMessage(message);
                };

                this.websocket.onerror = (err) => {
                    console.error(`[${this.id}] Connection Error`, err);
                    this.updateStatusUI('Offline');
                    if (this.onConnectionStatus) this.onConnectionStatus('Error');
                };

                this.websocket.onclose = () => {
                    console.log(`[${this.id}] Connection Closed`);
                    this.updateStatusUI('Offline');
                };
            } catch (e) {
                console.error(`[${this.id}] Init Error`, e);
                if (this.onConnectionStatus) this.onConnectionStatus('Error');
            }
        }

        destroy() {
            if (this.websocket) {
                this.websocket.close();
            }
            if (this.meterValueIntervalId) {
                clearInterval(this.meterValueIntervalId);
            }
            this.element.remove();
            if (this.onDestroy) this.onDestroy(this.id);
        }

        sendMessage(type, uniqueId, action, payload = {}) {
            if (this.websocket && this.websocket.readyState === WebSocket.OPEN) {
                const message = [type, uniqueId, action, payload];
                this.websocket.send(JSON.stringify(message));
                console.log(`[${this.id}] SENT:`, message);
                return message;
            }
            return null;
        }
        
        generateUniqueId = () => `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
        
        sendRequest(action, payload) { 
            return this.sendMessage(2, this.generateUniqueId(), action, payload); 
        }
        
        sendResponse(uniqueId, payload) { 
            return this.sendMessage(3, uniqueId, payload); 
        }

        createElement() {
            this.element = document.createElement('div');
            this.element.className = 'status-card fade-in'; // Thêm class fade-in cho hiệu ứng
            this.element.innerHTML = `
                <div class="card-toolbar">
                    <span class="card-title-id"><i class="fa-solid fa-charging-station"></i> ${this.id}</span>
                    <button class="close-simulator-btn" title="Close Station"><i class="fa-solid fa-xmark"></i></button>
                </div>
                <div class="status-display status-available">
                    <div class="status-icon-wrapper"><i class="fas fa-check-circle status-icon"></i></div>
                    <div class="status-text">Available</div>
                </div>
                <div class="connector-section">
                    <div class="connector-header"><h4>Connector 1</h4><div class="live-indicator"><span class="dot"></span> LIVE</div></div>
                    <div class="connector-status-grid">
                        <button class="connector-status-item interactive plug-status-btn"><i class="fas fa-plug"></i><span class="connector-status-text">Unplugged</span></button>
                        <button class="connector-status-item interactive ev-status-btn" disabled><i class="fas fa-car"></i><span class="ev-status-text">Ready</span></button>
                    </div>
                </div>
                <div class="metrics-grid">
                    <div class="metric-item"><span class="metric-label">Energy</span><span class="metric-value energy-value">0 Wh</span></div>
                    <div class="metric-item"><span class="metric-label">Power</span><span class="metric-value power-value">0 W</span></div>
                </div>
                <div class="action-footer"><button class="action-btn start-stop-btn" disabled>Start Charging</button></div>
                <div class="custom-actions-section">
                    <h4>Custom Actions</h4>
                    <div class="data-transfer-form">
                        <input type="text" class="vendor-id-input" placeholder="Vendor ID" value="WebSimVendor">
                        <input type="text" class="data-input" placeholder="Data">
                        <button class="action-btn send-data-transfer-btn">Send DataTransfer</button>
                    </div>
                </div>
            `;
            this.container.appendChild(this.element);
        }
        
        cacheDOMElements() {
            this.dom = {
                statusDisplay: this.element.querySelector('.status-display'),
                statusIcon: this.element.querySelector('.status-icon'),
                statusText: this.element.querySelector('.status-text'),
                startStopBtn: this.element.querySelector('.start-stop-btn'),
                plugStatusBtn: this.element.querySelector('.plug-status-btn'),
                evStatusBtn: this.element.querySelector('.ev-status-btn'),
                plugStatusText: this.element.querySelector('.plug-status-btn .connector-status-text'),
                evStatusText: this.element.querySelector('.ev-status-btn .ev-status-text'),
                energyValue: this.element.querySelector('.energy-value'),
                powerValue: this.element.querySelector('.power-value'),
                vendorIdInput: this.element.querySelector('.vendor-id-input'),
                dataInput: this.element.querySelector('.data-input'),
                sendDataTransferBtn: this.element.querySelector('.send-data-transfer-btn'),
                closeBtn: this.element.querySelector('.close-simulator-btn'), 
            };
        }

        addEventListeners() {
            // Nút đóng trạm
            this.dom.closeBtn.addEventListener('click', () => {
                if (confirm(`Bạn có chắc muốn tắt trạm giả lập ${this.id}?`)) {
                    this.destroy();
                }
            });

            this.dom.startStopBtn.addEventListener('click', () => this.handleLocalStartStop());
            
            this.dom.plugStatusBtn.addEventListener('click', () => {
                this.isPluggedIn = !this.isPluggedIn;
                this.dom.plugStatusBtn.classList.toggle('active', this.isPluggedIn);
                this.dom.plugStatusText.textContent = this.isPluggedIn ? 'Plugged In' : 'Unplugged';
                
                if (this.isPluggedIn) {
                    this.dom.evStatusBtn.disabled = false;
                    this.sendRequest("StatusNotification", { connectorId: 1, status: "Unavailable", errorCode: "NoError" });
                    this.updateStatusUI('Unavailable');
                } else {
                    this.isEvReady = false;
                    this.dom.evStatusBtn.disabled = true;
                    this.dom.evStatusBtn.classList.remove('active');
                    this.sendRequest("StatusNotification", { connectorId: 1, status: "Available", errorCode: "NoError" });
                    this.updateStatusUI('Available');
                }
                this.checkStartButtonState();
            });

            this.dom.evStatusBtn.addEventListener('click', () => {
                this.isEvReady = !this.isEvReady;
                this.dom.evStatusBtn.classList.toggle('active', this.isEvReady);
                
                if (this.isEvReady && this.isPluggedIn) {
                    this.sendRequest("StatusNotification", { connectorId: 1, status: "Preparing", errorCode: "NoError" });
                    this.updateStatusUI('Preparing');
                } else if (this.isPluggedIn) {
                    this.sendRequest("StatusNotification", { connectorId: 1, status: "Unavailable", errorCode: "NoError" });
                    this.updateStatusUI('Unavailable');
                }
                
                this.checkStartButtonState();
            });

            this.dom.sendDataTransferBtn.addEventListener('click', () => {
                const vendorId = this.dom.vendorIdInput.value;
                const data = this.dom.dataInput.value;
                if (vendorId) {
                    this.sendRequest('DataTransfer', { vendorId, data });
                    this.dom.dataInput.value = '';
                } else {
                    alert('Vendor ID is required.');
                }
            });
        }

        // --- OCPP MESSAGE HANDLING  ---
        handleMessage(message) {
            const [type, uniqueId, actionOrPayload, payload] = message;

            if (type === 2) { 
                this.handleRemoteCommand(uniqueId, actionOrPayload, payload);
            } else if (type === 3) { 
                if (actionOrPayload.status === 'Accepted' && actionOrPayload.interval) {
                    this.sendRequest("StatusNotification", { connectorId: 1, status: "Available", errorCode: "NoError" });
                    this.updateStatusUI('Available');
                }

                if (actionOrPayload.transactionId && actionOrPayload.idTagInfo && actionOrPayload.idTagInfo.status === 'Accepted') {
                    console.log(`[${this.id}] Transaction confirmed: ${actionOrPayload.transactionId}`);
                    this.transactionId = actionOrPayload.transactionId;
                    
                    this.sendRequest("StatusNotification", { connectorId: 1, status: "Charging", errorCode: "NoError" });
                    this.startSendingMeterValues(this.transactionId);
                    this.updateStatusUI('Charging');
                }
            }
        }

        handleRemoteCommand(uniqueId, action, payload) {
            console.log(`[${this.id}] Handling remote command: ${action}`);
            switch(action) {
                case 'RemoteStartTransaction':
                    if (this.isPluggedIn && this.isEvReady) {
                        this.sendResponse(uniqueId, { status: "Accepted" });
                        this.startChargingProcess(payload.idTag);
                    } else {
                        this.sendResponse(uniqueId, { status: "Rejected" });
                    }
                    break;
                case 'RemoteStopTransaction':
                    if (payload.transactionId === this.transactionId) {
                        this.sendResponse(uniqueId, { status: "Accepted" });
                        this.stopChargingProcess();
                    } else {
                        this.sendResponse(uniqueId, { status: "Rejected" });
                    }
                    break;
                case 'GetConfiguration':
                    const requestedKeys = payload.key || Object.keys(this.configuration);
                    const configurationKey = [];
                    const unknownKey = [];
                    requestedKeys.forEach(k => {
                        if (this.configuration.hasOwnProperty(k)) {
                            configurationKey.push({ key: k, readonly: false, value: this.configuration[k] });
                        } else {
                            unknownKey.push(k);
                        }
                    });
                    this.sendResponse(uniqueId, { configurationKey, unknownKey });
                    break;

                case 'ChangeConfiguration':
                    const { key, value } = payload;
                    if (this.configuration.hasOwnProperty(key)) {
                        this.configuration[key] = value;
                        this.sendResponse(uniqueId, { status: "Accepted" });
                    } else {
                        this.sendResponse(uniqueId, { status: "NotSupported" });
                    }
                    break;

                case 'ClearCache':
                    this.sendResponse(uniqueId, { status: "Accepted" });
                    break;
                
                case 'DataTransfer':
                    this.sendResponse(uniqueId, { status: "Accepted", data: "Processed" });
                    break;
                
                default:
                     this.sendResponse(uniqueId, { status: "Rejected" });
            }
        }
        
        handleLocalStartStop() {
            if (this.transactionId) {
                this.stopChargingProcess();
            } else {
                this.startChargingProcess("LOCAL_TAG");
            }
        }

        startChargingProcess(idTag) {
            this.sendRequest("Authorize", { idTag });
            this.sendRequest("StartTransaction", { 
                connectorId: 1, 
                idTag, 
                meterStart: 0, 
                timestamp: new Date().toISOString()
            });
        }

        stopChargingProcess() {
            this.sendRequest("StopTransaction", { 
                transactionId: this.transactionId, 
                meterStop: this.meterValue, 
                timestamp: new Date().toISOString() 
            });
            this.stopSendingMeterValues();
            this.sendRequest("StatusNotification", { connectorId: 1, status: "Finishing", errorCode: "NoError" });
            this.updateStatusUI('Finishing');
            
            setTimeout(() => {
                this.isEvReady = false;
                this.dom.evStatusBtn.classList.remove('active');

                const newStatus = this.isPluggedIn ? "Unavailable" : "Available";
                this.sendRequest("StatusNotification", { connectorId: 1, status: newStatus, errorCode: "NoError" });
                this.updateStatusUI(newStatus);
                this.transactionId = null; 
            }, 2000);
        }
        
        checkStartButtonState() {
            const isReadyToStart = this.isPluggedIn && this.isEvReady && this.dom.statusText.textContent === 'Preparing';
            this.dom.startStopBtn.disabled = !isReadyToStart;
        }

        updateStatusUI(status) {
            this.dom.statusDisplay.className = 'status-display';
            const btn = this.dom.startStopBtn;

            this.dom.plugStatusBtn.disabled = true;
            this.dom.evStatusBtn.disabled = true;
            btn.disabled = true;

            switch (status) {
                case 'Available':
                    this.dom.statusDisplay.classList.add('status-available');
                    this.dom.statusIcon.className = 'fas fa-check-circle status-icon';
                    this.dom.statusText.textContent = 'Available';
                    btn.textContent = 'Start Charging';
                    btn.className = 'action-btn start-stop-btn start';
                    this.dom.plugStatusBtn.disabled = false;
                    break;
                case 'Unavailable':
                    this.dom.statusDisplay.classList.add('status-unavailable');
                    this.dom.statusIcon.className = 'fas fa-pause-circle status-icon';
                    this.dom.statusText.textContent = 'Plugged In';
                    btn.textContent = 'Start Charging';
                    btn.className = 'action-btn start-stop-btn start';
                    this.dom.plugStatusBtn.disabled = false;
                    this.dom.evStatusBtn.disabled = false;
                    break;
                case 'Preparing':
                    this.dom.statusDisplay.classList.add('status-charging');
                    this.dom.statusIcon.className = 'fas fa-plug status-icon';
                    this.dom.statusText.textContent = 'Preparing';
                    btn.textContent = 'Start Charging';
                    btn.className = 'action-btn start-stop-btn start';
                    this.dom.plugStatusBtn.disabled = false;
                    this.dom.evStatusBtn.disabled = false;
                    this.checkStartButtonState();
                    break;
                case 'Charging':
                    this.dom.statusDisplay.classList.add('status-charging');
                    this.dom.statusIcon.className = 'fas fa-bolt status-icon';
                    this.dom.statusText.textContent = 'Charging';
                    btn.textContent = 'Stop Charging';
                    btn.className = 'action-btn start-stop-btn stop';
                    btn.disabled = false;
                    break;
                case 'Finishing':
                    this.dom.statusDisplay.classList.add('status-charging');
                    this.dom.statusIcon.className = 'fas fa-spinner fa-spin status-icon';
                    this.dom.statusText.textContent = 'Finishing...';
                    break;
                case 'Offline':
                    this.dom.statusDisplay.classList.add('status-error');
                    this.dom.statusIcon.className = 'fas fa-times-circle status-icon';
                    this.dom.statusText.textContent = 'Offline';
                    break;
            }
        }
        
        startSendingMeterValues(txId) {
            this.meterValue = 0;
            if (this.meterValueIntervalId) clearInterval(this.meterValueIntervalId);
            this.meterValueIntervalId = setInterval(() => {
                this.meterValue += 100;
                const power = Math.floor(Math.random() * (7000 - 6000 + 1) + 6000);
                this.dom.energyValue.textContent = `${this.meterValue} Wh`;
                this.dom.powerValue.textContent = `${power} W`;
                this.sendRequest("MeterValues", {
                    connectorId: 1,
                    transactionId: txId,
                    meterValue: [{ timestamp: new Date().toISOString(), sampledValue: [{ value: this.meterValue.toString(), unit: "Wh" }] }]
                });
            }, 5000);
        }
        
        stopSendingMeterValues() {
            clearInterval(this.meterValueIntervalId);
            this.meterValue = 0;
            this.dom.energyValue.textContent = '0 Wh';
            this.dom.powerValue.textContent = '0 W';
        }
    }
});