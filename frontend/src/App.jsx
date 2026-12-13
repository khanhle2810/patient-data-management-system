import { useEffect, useState } from "react";
import { ethers } from "ethers";

const CONTRACT_ADDRESS = "0x5FbDB2315678afecb367f032d93F642f64180aa3";

const CONTRACT_ABI = [
  "function roles(address) external view returns (uint8)",
  "function access(address, address) external view returns (bool)",
  "function register(uint8 r) external",
  "function addRecord(address patient, string calldata dataHash) external",
  "function grant(address doctor) external",
  "function revoke(address doctor) external",
  "function getRecords(address patient) external view returns (tuple(string dataHash, uint256 time, address createdBy)[])",
  "function getLogs() external view returns (tuple(address who, address patient, string action, uint256 time)[])",
];

const HARDHAT_CHAIN_ID_HEX = "0x7a69"; 
const LOCAL_STORAGE_KEY = "patient_records_local_v1";

const ROLE_LABELS = {
  0: "None (Chưa đăng ký)",
  1: "Patient (Bệnh nhân)",
  2: "Doctor (Bác sĩ)",
};

async function computeSha256Hex(text) {
  const encoder = new TextEncoder();
  const data = encoder.encode(text);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  const hex = hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
  return `0x${hex}`;
}

function readLocalStore() {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeLocalStore(store) {
  localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(store));
}

export default function App() {
  const [account, setAccount] = useState("");
  const [chainId, setChainId] = useState("");
  const [myRole, setMyRole] = useState(0);
  const [contract, setContract] = useState(null);
  const [status, setStatus] = useState("Sẵn sàng kết nối ví MetaMask.");

  // Đăng ký vai trò: 1 = Patient, 2 = Doctor
  const [selectedRole, setSelectedRole] = useState(1);

  // Phân quyền (Patient -> Doctor)
  const [doctorAddress, setDoctorAddress] = useState("0x70997970C51812dc3A010C7d01b50e0d17dc79C8");

  // Thêm hồ sơ bệnh án + nội dung gốc cho localStorage
  const [patientAddress, setPatientAddress] = useState("0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266");
  const [rawContent, setRawContent] = useState("");
  const [dataHash, setDataHash] = useState("");

  // Xem hồ sơ & nhật ký
  const [targetPatient, setTargetPatient] = useState("0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266");
  const [records, setRecords] = useState([]);
  const [logs, setLogs] = useState([]);

  // Lưu kết quả kiểm tra toàn vẹn theo index bản ghi
  const [integrityResults, setIntegrityResults] = useState({});
  const [localStoreTick, setLocalStoreTick] = useState(0);

  async function refreshMyRole(contractInstance, userAddr) {
    if (!contractInstance || !userAddr) return;
    try {
      const roleVal = await contractInstance.roles(userAddr);
      setMyRole(Number(roleVal));
    } catch {
      setMyRole(0);
    }
  }

  async function initContract(signerOrProvider, userAddr) {
    if (!CONTRACT_ADDRESS || CONTRACT_ABI.length === 0) {
      setStatus("Thiếu CONTRACT_ADDRESS.");
      return null;
    }
    const instance = new ethers.Contract(CONTRACT_ADDRESS, CONTRACT_ABI, signerOrProvider);
    setContract(instance);
    if (userAddr) {
      await refreshMyRole(instance, userAddr);
    }
    return instance;
  }

  async function connectWallet() {
    try {
      if (!window.ethereum) {
        setStatus("Không tìm thấy MetaMask trên trình duyệt.");
        return;
      }

      const accounts = await window.ethereum.request({ method: "eth_requestAccounts" });
      let currentChainId = await window.ethereum.request({ method: "eth_chainId" });

      if (currentChainId !== HARDHAT_CHAIN_ID_HEX) {
        try {
          await window.ethereum.request({
            method: "wallet_switchEthereumChain",
            params: [{ chainId: HARDHAT_CHAIN_ID_HEX }],
          });
          currentChainId = await window.ethereum.request({ method: "eth_chainId" });
        } catch {
          setStatus("Vui lòng chuyển MetaMask sang mạng Hardhat Local (31337).");
          return;
        }
      }

      const provider = new ethers.BrowserProvider(window.ethereum);
      const signer = await provider.getSigner();

      setAccount(accounts[0]);
      setChainId(currentChainId);
      await initContract(signer, accounts[0]);
      setStatus(`Đã kết nối ví: ${accounts[0]}`);
    } catch (err) {
      setStatus(`Lỗi kết nối ví: ${err.shortMessage || err.message}`);
    }
  }

  async function handleRegister(e) {
    e.preventDefault();
    if (!contract) return;
    try {
      setStatus("Đang gửi giao dịch đăng ký vai trò...");
      const tx = await contract.register(Number(selectedRole));
      await tx.wait();
      await refreshMyRole(contract, account);
      setStatus(`Đăng ký vai trò ${ROLE_LABELS[Number(selectedRole)]} thành công!`);
    } catch (err) {
      setStatus(`Lỗi đăng ký: ${err.shortMessage || err.message}`);
    }
  }

  async function handleGrant(e) {
    e.preventDefault();
    if (!contract) return;
    try {
      setStatus("Đang cấp quyền cho bác sĩ...");
      const tx = await contract.grant(doctorAddress);
      await tx.wait();
      setStatus(`Đã cấp quyền cho bác sĩ ${doctorAddress}`);
    } catch (err) {
      setStatus(`Lỗi cấp quyền: ${err.shortMessage || err.message}`);
    }
  }

  async function handleRevoke() {
    if (!contract) return;
    try {
      setStatus("Đang thu hồi quyền của bác sĩ...");
      const tx = await contract.revoke(doctorAddress);
      await tx.wait();
      setStatus(`Đã thu hồi quyền của bác sĩ ${doctorAddress}`);
    } catch (err) {
      setStatus(`Lỗi thu hồi quyền: ${err.shortMessage || err.message}`);
    }
  }

  async function handleAddRecord(e) {
    e.preventDefault();
    if (!contract) return;

    const trimmedContent = rawContent.trim();
    const trimmedHashInput = dataHash.trim();

    if (!trimmedContent && !trimmedHashInput) {
      setStatus("Vui lòng nhập nội dung hồ sơ hoặc mã băm (dataHash).");
      return;
    }

    try {
      const finalHash = trimmedContent
        ? await computeSha256Hex(trimmedContent)
        : trimmedHashInput;

      setStatus("Đang lưu hash hồ sơ lên blockchain...");
      const tx = await contract.addRecord(patientAddress.trim(), finalHash);
      await tx.wait();

      const currentList = await contract.getRecords(patientAddress.trim());
      const newRecordIndex = Math.max(0, currentList.length - 1);

      if (trimmedContent) {
        const normalizedPatient = patientAddress.trim().toLowerCase();
        const store = readLocalStore();
        if (!store[normalizedPatient]) {
          store[normalizedPatient] = {};
        }
        store[normalizedPatient][newRecordIndex] = {
          content: trimmedContent,
          expectedHash: finalHash,
          updatedAt: Date.now(),
        };
        writeLocalStore(store);
        setLocalStoreTick((t) => t + 1);
      }

      setRawContent("");
      setDataHash("");
      setStatus(`Thêm hồ sơ thành công! Hash đã lên chain: ${finalHash}`);
    } catch (err) {
      setStatus(`Lỗi thêm hồ sơ: ${err.shortMessage || err.message}`);
    }
  }

  async function handleGetRecords(e) {
    e.preventDefault();
    if (!contract) return;
    try {
      setStatus("Đang tải hồ sơ bệnh án...");
      const res = await contract.getRecords(targetPatient.trim());
      const parsed = res.map((item, idx) => ({
        id: idx + 1,
        index: idx,
        dataHash: item.dataHash ?? item[0],
        time: Number(item.time ?? item[1] ?? 0),
        createdBy: item.createdBy ?? item[2],
      }));
      setRecords(parsed);
      setIntegrityResults({});
      setLocalStoreTick((t) => t + 1);
      setStatus(`Đã tải ${parsed.length} hồ sơ của bệnh nhân.`);
    } catch (err) {
      setRecords([]);
      setStatus(`Lỗi xem hồ sơ: ${err.shortMessage || err.message}`);
    }
  }

  async function handleVerifyIntegrity(record) {
    const normalizedPatient = targetPatient.trim().toLowerCase();
    const store = readLocalStore();
    const localEntry = store[normalizedPatient]?.[record.index];

    if (!localEntry || typeof localEntry.content !== "string") {
      const msg = "Không tìm thấy nội dung gốc tương ứng trong localStorage để đối chiếu.";
      setIntegrityResults((prev) => ({
        ...prev,
        [record.index]: { ok: false, message: msg },
      }));
      setStatus(`Bản ghi #${record.index + 1}: ${msg}`);
      return;
    }

    const recomputedHash = await computeSha256Hex(localEntry.content);
    const isMatch = recomputedHash.toLowerCase() === String(record.dataHash).toLowerCase();

    if (isMatch) {
      const msg = `Hợp lệ (Hash khớp: ${recomputedHash.slice(0, 18)}...)`;
      setIntegrityResults((prev) => ({
        ...prev,
        [record.index]: { ok: true, message: msg },
      }));
      setStatus(`Bản ghi #${record.index + 1} toàn vẹn — nội dung chưa bị sửa đổi.`);
    } else {
      const msg = `CẢNH BÁO: Hash không khớp! Chain: ${String(record.dataHash).slice(0, 16)}... | Local sau sửa: ${recomputedHash.slice(0, 16)}...`;
      setIntegrityResults((prev) => ({
        ...prev,
        [record.index]: { ok: false, message: msg },
      }));
      setStatus(`Bản ghi #${record.index + 1} bị phát hiện sửa đổi — hash không khớp!`);
    }
  }

  async function handleGetLogs() {
    if (!contract) return;
    try {
      setStatus("Đang tải nhật ký hoạt động (logs)...");
      const res = await contract.getLogs();
      const parsedLogs = res.map((item, idx) => ({
        id: idx + 1,
        who: item.who ?? item[0],
        patient: item.patient ?? item[1],
        action: item.action ?? item[2],
        time: Number(item.time ?? item[3] ?? 0),
      }));
      setLogs(parsedLogs);
      setStatus(`Đã tải ${parsedLogs.length} dòng nhật ký.`);
    } catch (err) {
      setStatus(`Lỗi tải logs: ${err.shortMessage || err.message}`);
    }
  }

  useEffect(() => {
    if (!window.ethereum) return;

    const onAccountsChanged = async (accounts) => {
      if (!accounts || accounts.length === 0) {
        setAccount("");
        setMyRole(0);
        setContract(null);
        setStatus("Ví đã ngắt kết nối.");
      } else {
        setAccount(accounts[0]);
        const provider = new ethers.BrowserProvider(window.ethereum);
        const signer = await provider.getSigner();
        await initContract(signer, accounts[0]);
        setStatus(`Đã chuyển tài khoản sang: ${accounts[0]}`);
      }
    };

    const onChainChanged = (newChainId) => {
      setChainId(newChainId);
      window.location.reload();
    };

    window.ethereum.on("accountsChanged", onAccountsChanged);
    window.ethereum.on("chainChanged", onChainChanged);

    return () => {
      window.ethereum.removeListener("accountsChanged", onAccountsChanged);
      window.ethereum.removeListener("chainChanged", onChainChanged);
    };
  }, []);

  const currentLocalStore = readLocalStore();
  const currentPatientLocalRecords = currentLocalStore[targetPatient.trim().toLowerCase()] || {};

  return (
    <div style={{ maxWidth: 880, margin: "28px auto", padding: "0 16px", fontFamily: "sans-serif" }}>
      <h1>Patient Data Management System</h1>

      <div style={{ border: "1px solid #ccc", borderRadius: 8, padding: 14, marginBottom: 18 }}>
        <button onClick={connectWallet} style={{ padding: "8px 14px", cursor: "pointer" }}>
          {account ? "Đã kết nối MetaMask" : "Kết nối MetaMask"}
        </button>
        <p><strong>Ví hiện tại:</strong> {account || "Chưa kết nối"}</p>
        <p><strong>Vai trò của ví này:</strong> {ROLE_LABELS[myRole] || myRole}</p>
        <p><strong>Chain ID:</strong> {chainId ? `${chainId} (${parseInt(chainId, 16)})` : "Chưa rõ"}</p>
        <p><strong>Trạng thái:</strong> {status}</p>
      </div>

      <div style={{ border: "1px solid #ccc", borderRadius: 8, padding: 14, marginBottom: 18 }}>
        <h2>1. Đăng ký vai trò</h2>
        <form onSubmit={handleRegister} style={{ display: "flex", gap: 10, alignItems: "center" }}>
          <select
            value={selectedRole}
            onChange={(e) => setSelectedRole(Number(e.target.value))}
            style={{ padding: 8 }}
          >
            <option value={1}>1 - Patient (Bệnh nhân)</option>
            <option value={2}>2 - Doctor (Bác sĩ)</option>
          </select>
          <button type="submit" style={{ padding: "8px 14px", cursor: "pointer" }}>
            Đăng ký
          </button>
        </form>
      </div>

      <div style={{ border: "1px solid #ccc", borderRadius: 8, padding: 14, marginBottom: 18 }}>
        <h2>2. Cấp / Thu hồi quyền truy cập (Bệnh nhân)</h2>
        <form onSubmit={handleGrant} style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <input
            type="text"
            placeholder="Địa chỉ ví Bác sĩ (0x...)"
            value={doctorAddress}
            onChange={(e) => setDoctorAddress(e.target.value)}
            style={{ flex: 1, minWidth: 280, padding: 8 }}
            required
          />
          <button type="submit" style={{ padding: "8px 12px", cursor: "pointer" }}>
            Grant (Cấp quyền)
          </button>
          <button
            type="button"
            onClick={handleRevoke}
            style={{ padding: "8px 12px", cursor: "pointer" }}
          >
            Revoke (Thu hồi)
          </button>
        </form>
      </div>

      <div style={{ border: "1px solid #ccc", borderRadius: 8, padding: 14, marginBottom: 18 }}>
        <h2>3. Thêm hồ sơ bệnh án</h2>
        <form onSubmit={handleAddRecord} style={{ display: "grid", gap: 10 }}>
          <input
            type="text"
            placeholder="Địa chỉ ví Bệnh nhân (0x...)"
            value={patientAddress}
            onChange={(e) => setPatientAddress(e.target.value)}
            style={{ padding: 8 }}
            required
          />
          <input
            type="text"
            placeholder='Nội dung hồ sơ (vd: "Huyết áp 120/80, tiền sử dị ứng penicillin") — tự băm SHA-256 & lưu localStorage'
            value={rawContent}
            onChange={(e) => setRawContent(e.target.value)}
            style={{ padding: 8 }}
          />
          <input
            type="text"
            placeholder="Hoặc nhập sẵn mã băm (dataHash) nếu không dùng nội dung gốc ở trên"
            value={dataHash}
            onChange={(e) => setDataHash(e.target.value)}
            style={{ padding: 8 }}
          />
          <button type="submit" style={{ padding: "8px 14px", width: "fit-content", cursor: "pointer" }}>
            Add Record
          </button>
        </form>
      </div>

      <div style={{ border: "1px solid #ccc", borderRadius: 8, padding: 14, marginBottom: 18 }}>
        <h2>4. Xem hồ sơ bệnh án &amp; Kiểm tra toàn vẹn</h2>
        <form onSubmit={handleGetRecords} style={{ display: "flex", gap: 8, marginBottom: 12 }}>
          <input
            type="text"
            placeholder="Địa chỉ ví Bệnh nhân cần xem"
            value={targetPatient}
            onChange={(e) => setTargetPatient(e.target.value)}
            style={{ flex: 1, padding: 8 }}
            required
          />
          <button type="submit" style={{ padding: "8px 14px", cursor: "pointer" }}>
            Get Records
          </button>
        </form>

        {records.length === 0 ? (
          <p>Chưa có hồ sơ nào được hiển thị.</p>
        ) : (
          records.map((r) => {
            const checkResult = integrityResults[r.index];
            const savedLocal = currentPatientLocalRecords[r.index];
            return (
              <div
                key={r.id}
                style={{ border: "1px solid #e0e0e0", borderRadius: 6, padding: 10, marginBottom: 10 }}
              >
                <p><strong>Bản ghi #{r.id}</strong></p>
                <p><strong>Data Hash (trên chain):</strong> {r.dataHash}</p>
                <p><strong>Người tạo (createdBy):</strong> {r.createdBy}</p>
                {r.time > 0 && <p><strong>Thời gian:</strong> {new Date(r.time * 1000).toLocaleString()}</p>}
                {savedLocal && (
                  <p>
                    <strong>Nội dung đang lưu trong localStorage:</strong> {savedLocal.content}
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => handleVerifyIntegrity(r)}
                  style={{ padding: "6px 12px", cursor: "pointer", marginTop: 4 }}
                >
                  Kiểm tra toàn vẹn
                </button>
                {checkResult && (
                  <p
                    style={{
                      marginTop: 8,
                      fontWeight: "bold",
                      color: checkResult.ok ? "green" : "crimson",
                    }}
                  >
                    {checkResult.message}
                  </p>
                )}
              </div>
            );
          })
        )}

        <div style={{ marginTop: 14, paddingTop: 10, borderTop: "1px dashed #ccc" }}>
          <p style={{ fontSize: 13, color: "#555" }} data-tick={localStoreTick}>
            <strong>Key localStorage:</strong> <code>{LOCAL_STORAGE_KEY}</code> (dùng để giả lập sửa đổi dữ liệu off-chain khi demo Bước 9)
          </p>
        </div>
      </div>

      <div style={{ border: "1px solid #ccc", borderRadius: 8, padding: 14 }}>
        <h2>5. Nhật ký hệ thống (Logs)</h2>
        <button onClick={handleGetLogs} style={{ padding: "8px 14px", cursor: "pointer", marginBottom: 12 }}>
          Get Logs
        </button>

        {logs.length === 0 ? (
          <p>Chưa tải nhật ký.</p>
        ) : (
          logs.map((l) => (
            <div key={l.id} style={{ border: "1px solid #e0e0e0", borderRadius: 6, padding: 10, marginBottom: 8 }}>
              <p><strong>#{l.id} - Action:</strong> {l.action}</p>
              <p><strong>Who:</strong> {l.who}</p>
              <p><strong>Patient:</strong> {l.patient}</p>
              {l.time > 0 && <p><strong>Time:</strong> {new Date(l.time * 1000).toLocaleString()}</p>}
            </div>
          ))
        )}
      </div>
    </div>
  );
}