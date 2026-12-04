


import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Search, Eye, Edit, MapPin, Clock, User, RefreshCw, CheckCircle, UserCheck, X, Printer, LayoutGrid, Table, Trash2 } from 'lucide-react';
import api from '../utils/api';
import StickerDesignerModal from '../components/stickers/StickerDesignerModal';

const Deliveries = () => {
  const [deliveries, setDeliveries] = useState([]);
  const [filteredDeliveries, setFilteredDeliveries] = useState([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [areaFilter, setAreaFilter] = useState('all');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [totalDeliveriesCount, setTotalDeliveriesCount] = useState(0);
  const [selectedDate, setSelectedDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [selectedDeliveries, setSelectedDeliveries] = useState(() => new Set());
  const [availableDrivers, setAvailableDrivers] = useState([]);
  const [isAssignModalOpen, setIsAssignModalOpen] = useState(false);
  const [isDriversLoading, setIsDriversLoading] = useState(false);
  const [selectedDriverId, setSelectedDriverId] = useState('');
  const [assignError, setAssignError] = useState('');
  const [isAssigning, setIsAssigning] = useState(false);
  const [stickerDeliveries, setStickerDeliveries] = useState([]);
  const [isStickerModalOpen, setIsStickerModalOpen] = useState(false);
  const [viewMode, setViewMode] = useState('table');
  const [deleteStartDate, setDeleteStartDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [deleteEndDate, setDeleteEndDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteMessage, setDeleteMessage] = useState('');
  const MAX_FETCH_LIMIT = 2000;


  return (
    <>
      <div className="p-3 md:p-6 space-y-4 md:space-y-6">
        <div className="flex flex-col gap-3 md:gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <h1 className="text-xl md:text-2xl font-bold text-gray-900">Deliveries</h1>
            <p className="text-gray-600 text-xs md:text-sm">
              Showing {filteredDeliveries.length} of {totalDeliveriesCount} deliveries
            </p>
          </div>
          
          <div className="flex flex-col sm:flex-row flex-wrap items-center gap-2 sm:gap-3">
            <button
              className="w-full sm:w-auto flex items-center justify-center px-3 md:px-4 py-2.5 md:py-2 text-gray-600 bg-gray-200 rounded-lg disabled:opacity-50 active:bg-gray-300 text-sm md:text-base h-10 md:h-auto"
              onClick={() => {}}
            >
              <RefreshCw className="w-4 md:w-5 h-4 md:h-5 mr-1 md:mr-2" />
              <span className="hidden sm:inline">Refresh</span>
            </button>
          </div>
        </div>

        <div className="flex flex-col md:flex-row items-center gap-3 md:gap-4">
          <div className="relative flex-1 w-full md:max-w-md">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-4 md:w-5 h-4 md:h-5" />
            <input
              type="text"
              placeholder="Search..."
              className="w-full pl-9 md:pl-10 pr-3 md:pr-4 py-2.5 border border-gray-300 rounded-lg outline-none text-sm md:text-base"
            />
          </div>
          <select className="w-full md:w-auto px-3 md:px-4 py-2.5 border border-gray-300 rounded-lg outline-none text-sm md:text-base">
            <option>All Status</option>
          </select>
        </div>
      </div>

    </>
  );
};

export default Deliveries;
