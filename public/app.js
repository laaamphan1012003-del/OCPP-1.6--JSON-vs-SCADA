document.addEventListener('DOMContentLoaded', () => {
    const chargersContainer = document.getElementById('chargers-container');
    const chargePointCards = new Map();
    const globalLogBody = document.getElementById('global-log-body');
    const MAX_LOG_ROWS = 100;

    let ws; 

    function sendRemoteCommand(command, chargePointId, params = {}) {
        if (ws && ws.readyState === WebSocket.OPEN) {
            const message = { type: 'remoteCommand', command, chargePointId, params };
            ws.send(JSON.stringify(message));
            console.log('Sent command:', message);
        } else {
            alert('Không thể gửi lệnh. Mất kết nối tới server.');
        }
    }

    function parseOcppMessage(logData) {
        const { direction, message, action: originalAction, chargePointId } = logData;
        const [msgType, msgId, actionOrPayload, payload] = message;

        if (direction === 'request' && chargePointId === 'CSMS_Dashboard') {
             return { action: actionOrPayload, payload: payload };
        }
        if (direction === 'request') return { action: actionOrPayload, payload };
        if (direction === 'response') return { action: originalAction || 'Response', payload: actionOrPayload };
        if (direction === 'info') return { action: 'Info', payload: { message: message[1] }};
        return { action: 'Unknown', payload: {} };
    }

    function addLogRow(data) {
        const { action, payload } = parseOcppMessage(data);
        const row = document.createElement('tr');
        const isRequest = data.direction === 'request';
        const directionClass = isRequest ? 'request' : 'response';
        const directionArrow = isRequest ? '➡️' : '⬅️';
        const directionText = data.chargePointId === 'CSMS_Dashboard' ? 'CSMS' : data.chargePointId;

        row.innerHTML = `
            <td>${new Date().toLocaleTimeString()}</td>
            <td class="direction-${directionClass}">${directionArrow} ${isRequest ? 'To' : 'From'}</td>
            <td>${directionText}</td>
            <td>${action}</td>
            <td class="payload-cell"><pre>${JSON.stringify(payload, null, 2)}</pre></td>
        `;
        
        if(data.direction === 'info') {
            row.classList.add('info-log');
            row.querySelector('td:nth-child(2)').textContent = 'ℹ️';
        }

        globalLogBody.prepend(row);
        if (globalLogBody.rows.length > MAX_LOG_ROWS) {
            globalLogBody.deleteRow(-1);
        }
    }

    class ChargePointCard {
        constructor(id, initialState) {
            this.id = id;
            this.state = { energy: 0, ...initialState };
            this.activePhases = [true, false, false]; 
            this.render();
            this.updateAll(initialState);
        }

        render() {
            this.element = document.createElement('div');
            this.element.className = 'charger-card';
            this.element.id = `charger-${this.id}`;
            this.element.innerHTML = `
                <div class="card-header">
                    <h3><i class="fa-solid fa-charging-station"></i> ${this.id}</h3>
                    <div class="header-icons">
                        <i class="fa-solid fa-heart-pulse heartbeat-icon"></i>
                        <div class="status-tag status-disconnected">
                            <span class="status-dot"></span>
                            <span class="status-text">Disconnected</span>
                        </div>
                    </div>
                </div>
                <div class="card-body">
                    <div class="info-row">
                        <span><strong>Vendor:</strong> <span class="vendor-info">N/A</span></span>
                        <span><strong>Model:</strong> <span class="model-info">N/A</span></span>
                    </div>
                    
                    <!-- LOAD SELECTION UI -->
                    <div class="load-section">
                        <h4>Active Loads (Phases)</h4>
                        <div class="load-selector">
                            <!-- Data-load index: 0, 1, 2 tương ứng với mảng activePhases -->
                            <div class="load-rect active" data-index="0">Load 1</div>
                            <div class="load-rect" data-index="1">Load 2</div>
                            <div class="load-rect" data-index="2">Load 3</div>
                        </div>
                    </div>

                    <!-- ELECTRICAL PARAMETERS UI (12 Items) -->
                    <div class="electrical-params">
                        <!-- Voltages -->
                        <div class="param-item">
                            <span class="param-label">V (Avg Phase)</span>
                            <span class="param-value v-val">0 V</span>
                        </div>
                        <div class="param-item">
                            <span class="param-label">Vab</span>
                            <span class="param-value vab-val">0 V</span>
                        </div>
                        <div class="param-item">
                            <span class="param-label">Vbc</span>
                            <span class="param-value vbc-val">0 V</span>
                        </div>
                        <div class="param-item">
                            <span class="param-label">Vca</span>
                            <span class="param-value vca-val">0 V</span>
                        </div>
                        
                        <!-- Currents -->
                        <div class="param-item">
                            <span class="param-label">I (Sum)</span>
                            <span class="param-value i-val">0 A</span>
                        </div>
                        <div class="param-item">
                            <span class="param-label">Ia</span>
                            <span class="param-value ia-val">0 A</span>
                        </div>
                        <div class="param-item">
                            <span class="param-label">Ib</span>
                            <span class="param-value ib-val">0 A</span>
                        </div>
                        <div class="param-item">
                            <span class="param-label">Ic</span>
                            <span class="param-value ic-val">0 A</span>
                        </div>

                        <!-- Power & Energy -->
                        <div class="param-item">
                            <span class="param-label">P (Total)</span>
                            <span class="param-value p-val">0 kW</span>
                        </div>
                        <div class="param-item">
                            <span class="param-label">Q (Total)</span>
                            <span class="param-value q-val">0 kVAR</span>
                        </div>
                        <div class="param-item">
                            <span class="param-label">PF</span>
                            <span class="param-value pf-val">0.00</span>
                        </div>
                        <div class="param-item highlight">
                            <span class="param-label">Energy (E)</span>
                            <span class="param-value energy-info">0 kWh</span>
                        </div>
                    </div>
                </div>
                <div class="card-actions">
                     <button class="action-btn main-action-btn" disabled>Start Charging</button>
                </div>
            `;
            chargersContainer.appendChild(this.element);

            this.dom = {
                statusTag: this.element.querySelector('.status-tag'),
                statusText: this.element.querySelector('.status-text'),
                vendorInfo: this.element.querySelector('.vendor-info'),
                modelInfo: this.element.querySelector('.model-info'),
                actionBtn: this.element.querySelector('.main-action-btn'),
                energyInfo: this.element.querySelector('.energy-info'),
                heartbeatIcon: this.element.querySelector('.heartbeat-icon'),
                
                // Params DOM Elements
                vVal: this.element.querySelector('.v-val'),
                vabVal: this.element.querySelector('.vab-val'),
                vbcVal: this.element.querySelector('.vbc-val'),
                vcaVal: this.element.querySelector('.vca-val'),
                
                iVal: this.element.querySelector('.i-val'),
                iaVal: this.element.querySelector('.ia-val'),
                ibVal: this.element.querySelector('.ib-val'),
                icVal: this.element.querySelector('.ic-val'),
                
                pVal: this.element.querySelector('.p-val'),
                qVal: this.element.querySelector('.q-val'),
                pfVal: this.element.querySelector('.pf-val'),
                
                loadRects: this.element.querySelectorAll('.load-rect')
            };

            this.addEventListeners();
        }
        
        addEventListeners() {
            this.dom.actionBtn.addEventListener('click', () => {
                if (this.state.transactionId) {
                    sendRemoteCommand('RemoteStopTransaction', this.id, { transactionId: this.state.transactionId });
                } else {
                    const idTag = prompt("Enter ID Tag to start transaction:", "048E0B84");
                    if (idTag) {
                        sendRemoteCommand('RemoteStartTransaction', this.id, { idTag });
                    }
                }
            });

            // Load Selection Logic (Independent Toggle)
            this.dom.loadRects.forEach(rect => {
                rect.addEventListener('click', () => {
                    const index = parseInt(rect.dataset.index);
                    
                    // Toggle trạng thái: true -> false, false -> true
                    this.activePhases[index] = !this.activePhases[index];
                    
                    // Cập nhật UI ngay lập tức cho nút vừa bấm
                    if (this.activePhases[index]) {
                        rect.classList.add('active');
                    } else {
                        rect.classList.remove('active');
                    }

                    // Tính toán lại thông số điện
                    this.calculateElectricalParameters();
                });
            });
        }

        updateActionButton() {
            const btn = this.dom.actionBtn;
            
            if (this.state.transactionId) {
                btn.textContent = 'Stop Charging';
                btn.className = 'action-btn main-action-btn stop-btn';
                btn.disabled = this.state.status !== 'Charging';
            } else {
                btn.textContent = 'Start Charging';
                btn.className = 'action-btn main-action-btn start-btn';
                btn.disabled = this.state.status !== 'Preparing';
            }
        }

        updateAll(newState) {
            this.state = { ...this.state, ...newState };
            this.dom.vendorInfo.textContent = this.state.vendor || 'N/A';
            this.dom.modelInfo.textContent = this.state.model || 'N/A';
            this.updateConnectionStatus(true);
            this.updateStatus(this.state.status);
            this.updateTransaction(this.state.transactionId);
        }

        updateConnectionStatus(isConnected) {
            this.updateStatus(isConnected ? (this.state.status || 'Available') : 'Disconnected');
        }

        updateStatus(status) {
            this.state.status = status;
            this.dom.statusTag.className = 'status-tag';
            this.dom.statusText.textContent = status;

            switch (status) {
                case 'Available':
                case 'Preparing':
                case 'Unavailable':
                    this.dom.statusTag.classList.add('status-available');
                    break;
                case 'Charging':
                case 'SuspendedEVSE':
                case 'SuspendedEV':
                    this.dom.statusTag.classList.add('status-charging');
                    break;
                case 'Finishing':
                    this.dom.statusTag.classList.add('status-finishing');
                    break;
                case 'Faulted':
                    this.dom.statusTag.classList.add('status-faulted');
                    break;
                default:
                    this.dom.statusTag.classList.add('status-disconnected');
                    break;
            }
            this.updateActionButton();
            this.calculateElectricalParameters();
        }

        updateTransaction(transactionId) {
            this.state.transactionId = transactionId;
            if (transactionId && !this.state.energy) {
                 this.updateEnergy(0);
            }
            this.updateActionButton();
            this.calculateElectricalParameters();
        }

        updateEnergy(wh) {
            this.state.energy = wh;
            const kwh = (wh / 1000).toFixed(2);
            this.dom.energyInfo.textContent = `${kwh} kWh`;
            // Cập nhật thông số khi năng lượng thay đổi (tức là đang sạc)
            this.calculateElectricalParameters();
        }
        
        // --- LOGIC TÍNH TOÁN THÔNG SỐ ĐIỆN (REAL PHYSICS) ---
        calculateElectricalParameters() {
            // 1. Luôn có điện (230V +/- 3V)
            const voltageNoise = () => (Math.random() - 0.5) * 6; // Dao động khoảng +/- 3V
            let Va = 230 + voltageNoise();
            let Vb = 230 + voltageNoise();
            let Vc = 230 + voltageNoise();

            let Ia = 0, Ib = 0, Ic = 0;       
            let P_total = 0, Q_total = 0;
            let PF = 0; 

            if (this.state.status === 'Charging') {
                // 2. 32A per phase (Tiêu chuẩn AC 22kW)
                const BASE_CURRENT = 32; 
                const currentNoise = () => (Math.random() - 0.5) * 1.5; // Dao động dòng +/- 0.75A

                if (this.activePhases[0]) Ia = BASE_CURRENT + currentNoise();
                if (this.activePhases[1]) Ib = BASE_CURRENT + currentNoise();
                if (this.activePhases[2]) Ic = BASE_CURRENT + currentNoise();

                // 3. Hệ số công suất (Power Facto > 0.98)
                const getPF = () => 0.98 + (Math.random() * 0.02); // 0.98 - 1.00
                const PFa = this.activePhases[0] ? getPF() : 0;
                const PFb = this.activePhases[1] ? getPF() : 0;
                const PFc = this.activePhases[2] ? getPF() : 0;

                // 4. Tính toán Công suất (Power Calculation)
                // P (Active Power - kW) = V * I * PF / 1000
                const Pa = (Va * Ia * PFa) / 1000;
                const Pb = (Vb * Ib * PFb) / 1000;
                const Pc = (Vc * Ic * PFc) / 1000;
                P_total = Pa + Pb + Pc;

                // S (Apparent Power - kVA) = V * I / 1000
                const Sa = (Va * Ia) / 1000;
                const Sb = (Vb * Ib) / 1000;
                const Sc = (Vc * Ic) / 1000;

                // Q (Reactive Power - kVAR) = sqrt(S^2 - P^2)
                const Qa = Math.sqrt(Math.max(0, Sa*Sa - Pa*Pa));
                const Qb = Math.sqrt(Math.max(0, Sb*Sb - Pb*Pb));
                const Qc = Math.sqrt(Math.max(0, Sc*Sc - Pc*Pc));
                Q_total = Qa + Qb + Qc;

                // Tính PF trung bình hiển thị (chỉ tính các pha active)
                const activeCount = this.activePhases.filter(p => p).length;
                if (activeCount > 0) {
                    PF = (PFa + PFb + PFc) / activeCount;
                }
            }

            // 5. Tính điện áp dây (Line Voltages - Phase to Phase)
            // V_line = V_phase * sqrt(3) (Trong hệ thống 3 pha cân bằng)
            const Vab = Va * Math.sqrt(3);
            const Vbc = Vb * Math.sqrt(3);
            const Vca = Vc * Math.sqrt(3);

            // 6. Tính trung bình và tổng
            const V_avg = (Va + Vb + Vc) / 3;
            const I_sum = Ia + Ib + Ic;

            // --- CẬP NHẬT UI ---
            // Voltage (1 số lẻ)
            this.dom.vVal.textContent = `${V_avg.toFixed(1)} V`;
            this.dom.vabVal.textContent = `${Vab.toFixed(1)} V`;
            this.dom.vbcVal.textContent = `${Vbc.toFixed(1)} V`;
            this.dom.vcaVal.textContent = `${Vca.toFixed(1)} V`;

            // Current (1 số lẻ)
            this.dom.iVal.textContent = `${I_sum.toFixed(1)} A`;
            this.dom.iaVal.textContent = `${Ia.toFixed(1)} A`;
            this.dom.ibVal.textContent = `${Ib.toFixed(1)} A`;
            this.dom.icVal.textContent = `${Ic.toFixed(1)} A`;

            // Power (2 số lẻ)
            this.dom.pVal.textContent = `${P_total.toFixed(2)} kW`;
            this.dom.qVal.textContent = `${Q_total.toFixed(2)} kVAR`;
            this.dom.pfVal.textContent = `${PF.toFixed(2)}`;
        }

        triggerHeartbeat() {
            this.dom.heartbeatIcon.classList.add('active');
            setTimeout(() => {
                this.dom.heartbeatIcon.classList.remove('active');
            }, 1200);
        }
    }

    function connectDashboard() {
        const wsUrl = `ws://${window.location.host}/dashboard`;
        ws = new WebSocket(wsUrl);

        ws.onopen = () => console.log("Dashboard connected to CSMS.");
        ws.onmessage = (event) => {
            const data = JSON.parse(event.data);
            const { type, id } = data;

            if (type === 'log') {
                addLogRow(data);
                return;
            }
            
            if (type === 'fullStatus') {
                chargersContainer.innerHTML = '';
                chargePointCards.clear();
                data.chargePoints.forEach(cpState => {
                    if (!chargePointCards.has(cpState.id)) {
                        chargePointCards.set(cpState.id, new ChargePointCard(cpState.id, cpState));
                    }
                });
                return;
            }
            
            if (!id) return;

            let card = chargePointCards.get(id);
            if (!card && (type === 'connect' || type === 'boot')) {
                card = new ChargePointCard(data.id, data.state);
                chargePointCards.set(data.id, card);
            }
            
            if (!card) return;

            switch (type) {
                case 'connect':
                case 'boot':
                    card.updateAll(data.state);
                    break;
                case 'disconnect':
                    card.updateConnectionStatus(false);
                    break;
                case 'status':
                    card.updateStatus(data.status);
                    break;
                case 'transactionStart':
                    card.updateTransaction(data.transactionId);
                    break;
                case 'transactionStop':
                    card.updateTransaction(null);
                    break;
                case 'meterValue':
                    card.updateEnergy(data.value);
                    break;
                case 'heartbeat':
                    card.triggerHeartbeat();
                    break;
            }
        };

        ws.onclose = () => {
            console.log("Dashboard disconnected. Reconnecting...");
            chargePointCards.forEach(card => card.updateConnectionStatus(false));
            setTimeout(connectDashboard, 3000);
        };
    }
    
    connectDashboard();
});