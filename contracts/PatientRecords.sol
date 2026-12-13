// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

contract PatientRecords {
    enum Role { None, Patient, Doctor }

    struct Record {
        string dataHash;
        uint256 time;
        address createdBy;
    }

    struct Log {
        address who;
        address patient;
        string action;
        uint256 time;
    }

    mapping(address => Role) public roles;
    mapping(address => Record[]) private records;
    mapping(address => mapping(address => bool)) public access;
    Log[] private logs;

    function register(Role r) external {
        require(roles[msg.sender] == Role.None, "Da dang ky");
        require(r != Role.None, "Vai tro khong hop le");
        roles[msg.sender] = r;
    }

    function addRecord(address patient, string calldata dataHash) external {
        require(
            msg.sender == patient || access[patient][msg.sender],
            "Khong co quyen"
        );
        records[patient].push(Record(dataHash, block.timestamp, msg.sender));
        logs.push(Log(msg.sender, patient, "ADD_RECORD", block.timestamp));
    }

    function grant(address doctor) external {
        require(roles[msg.sender] == Role.Patient, "Chi benh nhan");
        require(roles[doctor] == Role.Doctor, "Dia chi nay khong phai bac si");
        access[msg.sender][doctor] = true;
        logs.push(Log(msg.sender, msg.sender, "GRANT", block.timestamp));
    }

    function revoke(address doctor) external {
        access[msg.sender][doctor] = false;
        logs.push(Log(msg.sender, msg.sender, "REVOKE", block.timestamp));
    }

    function getRecords(address patient) external view returns (Record[] memory) {
        require(
            msg.sender == patient || access[patient][msg.sender],
            "Khong co quyen xem"
        );
        return records[patient];
    }

    function getLogs() external view returns (Log[] memory) {
        return logs;
    }
}