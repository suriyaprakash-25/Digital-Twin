import { useState, useEffect } from 'react';
import { apiGet } from '../../utils/api';
import { Car, ChevronDown } from 'lucide-react';

const ContextPanel = ({ activeVehicleId, setActiveVehicleId }) => {
  const [vehicles, setVehicles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showDropdown, setShowDropdown] = useState(false);

  useEffect(() => {
    let active = true;
    const fetchVehicles = async () => {
      try {
        const data = await apiGet('/vehicles/myvehicles');
        const list = Array.isArray(data) ? data : (Array.isArray(data?.data) ? data.data : []);
        if (!active) return;
        setVehicles(list);
        if (list.length > 0 && !activeVehicleId) {
          setActiveVehicleId(list[0].id || list[0]._id);
        }
      } catch (err) {
        console.error('Failed to fetch vehicles for context panel', err);
      } finally {
        if (active) setLoading(false);
      }
    };
    fetchVehicles();
    return () => { active = false; };
  }, [activeVehicleId, setActiveVehicleId]);

  if (loading || vehicles.length === 0) return null;

  const getId = (v) => v.id || v._id;
  const getLabel = (v) => [v.brand || v.make, v.model].filter(Boolean).join(' ') || v.vehicleNumber || 'Vehicle';
  const activeVehicle = vehicles.find((v) => getId(v) === activeVehicleId) || vehicles[0];

  return (
    <div className="bg-slate-50 border-b border-slate-100 px-4 py-2 relative">
      <button
        type="button"
        onClick={() => setShowDropdown(!showDropdown)}
        aria-expanded={showDropdown}
        aria-haspopup="listbox"
        className="flex items-center gap-2 text-xs font-medium text-slate-600 hover:text-blue-600 transition-colors w-full"
      >
        <Car className="w-4 h-4 text-slate-400" />
        Context: <span className="text-slate-800 font-bold">{getLabel(activeVehicle)}</span>
        <ChevronDown className="w-3 h-3 ml-auto" />
      </button>

      {showDropdown && (
        <div className="absolute top-full left-0 w-full bg-white border border-slate-200 shadow-lg rounded-b-lg z-20 py-2">
          <div className="px-3 pb-2 mb-2 border-b border-slate-100 text-[10px] uppercase font-bold text-slate-400 tracking-wider">
            Select Context
          </div>
          {vehicles.map((v) => {
            const vid = getId(v);
            return (
              <button
                type="button"
                key={vid}
                onClick={() => {
                  setActiveVehicleId(vid);
                  setShowDropdown(false);
                }}
                className={`w-full text-left px-4 py-2 text-sm flex items-center gap-2 hover:bg-blue-50 ${activeVehicleId === vid ? 'text-blue-600 bg-blue-50/50 font-semibold' : 'text-slate-700'}`}
              >
                <Car className="w-4 h-4 opacity-50" />
                {getLabel(v)}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default ContextPanel;
