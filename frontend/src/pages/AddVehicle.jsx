import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiUpload, getErrorMessage } from '../utils/api';
import { compressImageFile, formatFileSize, MAX_UPLOAD_BYTES, MAX_UPLOAD_LABEL } from '../utils/imageCompression';
import { Car, CheckCircle, Hash, Calendar, Fuel, FileText, User, Phone, IndianRupee, Activity, Tag, FileCheck, Layers, Image as ImageIcon } from 'lucide-react';
import MediaManager from '../components/MediaManager';

const AddVehicle = () => {
    const [formData, setFormData] = useState({
        // Identity
        vehicleNumber: '', brand: '', model: '', variant: '', vehicleType: 'Car', fuelType: 'Petrol', color: '', year: '', registrationDate: '', registeredRTO: '',
        // Ownership
        ownerName: '', phone: '', ownershipCount: '1', purchaseDate: '', purchasePrice: '',
        // Verification
        chassisNumber: '', engineNumber: '',
        // Usage
        currentOdometerKm: '', averageMonthlyKm: ''
    });
    const [rcBookFile, setRcBookFile] = useState(null);
    const [insuranceFile, setInsuranceFile] = useState(null);
    const [status, setStatus] = useState({ type: '', message: '' });
    const [isLoading, setIsLoading] = useState(false);
    const [successResult, setSuccessResult] = useState(null);
    const navigate = useNavigate();

    const handleChange = (e) => {
        setFormData({ ...formData, [e.target.name]: e.target.value });
    };

    const handleDocumentChange = (setter, label) => async (e) => {
        const input = e.target;
        const file = input.files?.[0];
        if (!file) {
            setter(null);
            return;
        }
        const prepared = await compressImageFile(file);
        if (prepared.size > MAX_UPLOAD_BYTES) {
            setter(null);
            input.value = '';
            setStatus({
                type: 'error',
                message: `${label} is too large (${formatFileSize(prepared.size)}). Maximum allowed size is ${MAX_UPLOAD_LABEL} — please reduce its size and upload again.`,
            });
            return;
        }
        setStatus((prev) => (prev.type === 'error' ? { type: '', message: '' } : prev));
        setter(prepared);
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        setStatus({ type: '', message: '' });
        setIsLoading(true);

        try {
            const submitData = new FormData();
            Object.keys(formData).forEach(key => submitData.append(key, formData[key]));
            if (rcBookFile) submitData.append('rcBook', rcBookFile);
            if (insuranceFile) submitData.append('insuranceDocument', insuranceFile);

            const data = await apiUpload('/vehicles/add', submitData);

            setStatus({ type: 'success', message: 'Vehicle added successfully!' });
            setSuccessResult({ vehicleId: data.vehicleId });
        } catch (err) {
            setStatus({
                type: 'error',
                message: getErrorMessage(err, 'Failed to add vehicle. Please try again.')
            });
        } finally {
            setIsLoading(false);
        }
    };

    const renderInputGroup = (label, name, type = "text", icon = <Hash className="h-4 w-4 md:h-5 md:w-5" />, placeholder = "", options = null, extraProps = {}) => (
        <div className="space-y-1.5 pb-1 lg:pb-2">
            <label htmlFor={`vehicle-${name}`} className="text-xs md:text-sm font-bold text-slate-700">{label}</label>
            <div className="relative group">
                <div className="absolute inset-y-0 left-0 pl-3 md:pl-4 flex items-center pointer-events-none text-slate-400 group-focus-within:text-teal-500 transition-colors">
                    {icon}
                </div>
                {options ? (
                    <select
                        id={`vehicle-${name}`}
                        name={name}
                        value={formData[name]}
                        onChange={handleChange}
                        required={extraProps.required}
                        className="block w-full pl-9 pr-3 py-2 md:py-3 border border-slate-200 rounded-xl text-xs md:text-sm text-slate-900 bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 transition-all font-medium hover:border-slate-300 shadow-sm appearance-none cursor-pointer"
                    >
                        {options.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                    </select>
                ) : (
                    <input
                        id={`vehicle-${name}`}
                        name={name}
                        type={type}
                        placeholder={placeholder}
                        value={formData[name]}
                        onChange={handleChange}
                        {...extraProps}
                        className="block w-full pl-9 pr-3 py-2 md:py-3 border border-slate-200 rounded-xl text-xs md:text-sm text-slate-900 bg-slate-50 focus:bg-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 transition-all font-medium hover:border-slate-300 shadow-sm"
                    />
                )}
            </div>
        </div>
    );

    if (successResult) {
        return (
            <div className="max-w-3xl mx-auto py-8 px-4 animate-in fade-in zoom-in-95 duration-400">
                <div className="bg-white border border-slate-200 rounded-3xl shadow-xl overflow-hidden text-center p-8 md:p-12">
                    <div className="w-20 h-20 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto mb-6 shadow-inner animate-bounce">
                        <CheckCircle className="h-10 w-10" />
                    </div>

                    <span className="px-3 py-1 bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-black uppercase tracking-wider rounded-full">
                        Vehicle Registered
                    </span>

                    <h1 className="text-2xl md:text-4xl font-extrabold text-slate-900 mt-3 tracking-tight">
                        Vehicle Added Successfully
                    </h1>
                    <p className="text-slate-500 text-sm md:text-base mt-2 max-w-lg mx-auto font-medium">
                        Your vehicle has been successfully added to your profile.
                    </p>

                    {/* Media Manager Section */}
                    <div className="mt-8 mb-8 text-left border border-slate-100 bg-slate-50 rounded-2xl p-6 shadow-sm">
                        <h2 className="text-xl font-bold text-slate-900 mb-4">Upload Vehicle Photos (Optional)</h2>
                        <div className="space-y-4">
                            <MediaManager entityId={successResult.vehicleId} entityType="VEHICLE" category="VEHICLE_PROFILE" label="Vehicle Photos" />
                        </div>
                    </div>

                    {/* Action Buttons */}
                    <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
                        <button
                            onClick={() => navigate('/my-vehicles')}
                            className="w-full sm:w-auto px-6 py-3.5 bg-slate-900 text-white font-bold rounded-xl hover:bg-slate-800 transition-all flex items-center justify-center gap-2 text-sm cursor-pointer"
                        >
                            Back to My Vehicles
                        </button>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="max-w-4xl mx-auto animate-in fade-in slide-in-from-bottom-4 duration-500 pb-12 lg:pb-8">
            <header className="mb-3 md:mb-8">
                <h1 className="text-xl md:text-4xl font-extrabold text-slate-900 tracking-tight">Register Vehicle</h1>
                <p className="text-slate-550 mt-0.5 font-medium text-xs md:text-base">Create a comprehensive driveportz with production-grade lifecycle tracking.</p>
            </header>

            <form onSubmit={handleSubmit} className="space-y-4 md:space-y-8">
                {status.message && (
                    <div role={status.type === 'error' ? 'alert' : 'status'} className={`p-3 md:p-4 rounded-xl flex items-center gap-3 text-xs md:text-sm font-semibold shadow-sm ${status.type === 'success' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'
                        }`}>
                        {status.type === 'success' && <CheckCircle className="h-4.5 w-4.5 md:h-5 md:w-5" />}
                        {status.message}
                    </div>
                )}

                {/* Identity Details */}
                <div className="bg-white border border-slate-100 rounded-2xl md:rounded-3xl shadow-sm overflow-hidden">
                    <div className="bg-teal-50 px-4 py-2.5 md:px-8 md:py-5 border-b border-teal-100 flex items-center gap-2.5">
                        <div className="p-1 md:p-1.5 bg-teal-100 rounded-lg text-teal-600"><Car className="h-4 w-4 md:h-5 md:w-5" /></div>
                        <h2 className="text-sm md:text-xl font-bold text-slate-800">Identity Details</h2>
                    </div>
                    <div className="p-3 md:p-8 grid grid-cols-1 md:grid-cols-2 gap-2 md:gap-6">
                        {renderInputGroup("Vehicle Number *", "vehicleNumber", "text", <Hash className="h-4 w-4 md:h-5 md:w-5" />, "e.g. TN01AB1234", null, { required: true })}
                        {renderInputGroup("Vehicle Type", "vehicleType", "text", <Layers className="h-4 w-4 md:h-5 md:w-5" />, "", ["Commercial", "Car", "Bike", "Truck"])}
                        {renderInputGroup("Brand", "brand", "text", <Tag className="h-4 w-4 md:h-5 md:w-5" />, "e.g. Honda")}
                        {renderInputGroup("Model Name *", "model", "text", <Car className="h-4 w-4 md:h-5 md:w-5" />, "e.g. City", null, { required: true })}
                        {renderInputGroup("Variant", "variant", "text", <Layers className="h-4 w-4 md:h-5 md:w-5" />, "e.g. VX CVT")}
                        {renderInputGroup("Fuel Type *", "fuelType", "text", <Fuel className="h-4 w-4 md:h-5 md:w-5" />, "", ["Petrol", "Diesel", "Electric", "Hybrid", "CNG"], { required: true })}
                        {renderInputGroup("Color", "color", "text", <Tag className="h-4 w-4 md:h-5 md:w-5" />, "e.g. Lunar Silver")}
                        {renderInputGroup("Manufacturing Year *", "year", "number", <Calendar className="h-4 w-4 md:h-5 md:w-5" />, "e.g. 2021", null, { required: true, min: "1900", max: new Date().getFullYear() + 1 })}
                        {renderInputGroup("Registration Date", "registrationDate", "date", <Calendar className="h-4 w-4 md:h-5 md:w-5" />)}
                        {renderInputGroup("Registered RTO", "registeredRTO", "text", <CheckCircle className="h-4 w-4 md:h-5 md:w-5" />, "e.g. Chennai RTO")}
                    </div>
                </div>

                {/* Ownership Details */}
                <div className="bg-white border border-slate-100 rounded-2xl md:rounded-3xl shadow-sm overflow-hidden">
                    <div className="bg-teal-50 px-4 py-2.5 md:px-8 md:py-5 border-b border-teal-100 flex items-center gap-2.5">
                        <div className="p-1 md:p-1.5 bg-teal-100 rounded-lg text-teal-600"><User className="h-4 w-4 md:h-5 md:w-5" /></div>
                        <h2 className="text-sm md:text-xl font-bold text-slate-800">Ownership Details</h2>
                    </div>
                    <div className="p-3 md:p-8 grid grid-cols-1 md:grid-cols-2 gap-2 md:gap-6">
                        {renderInputGroup("Owner Name", "ownerName", "text", <User className="h-4 w-4 md:h-5 md:w-5" />, "e.g. John Doe")}
                        {renderInputGroup("Phone Number", "phone", "tel", <Phone className="h-4 w-4 md:h-5 md:w-5" />, "e.g. 9876543210")}
                        {renderInputGroup("Ownership Count", "ownershipCount", "number", <Hash className="h-4 w-4 md:h-5 md:w-5" />, "1", null, { min: 1 })}
                        {renderInputGroup("Purchase Date", "purchaseDate", "date", <Calendar className="h-4 w-4 md:h-5 md:w-5" />)}
                        {renderInputGroup("Purchase Price (₹)", "purchasePrice", "number", <IndianRupee className="h-4 w-4 md:h-5 md:w-5" />, "e.g. 1000000")}
                    </div>
                </div>

                {/* Verification & Usage */}
                <div className="bg-white border border-slate-100 rounded-2xl md:rounded-3xl shadow-sm overflow-hidden flex flex-col md:flex-row divide-y md:divide-y-0 md:divide-x divide-slate-100">
                    <div className="w-full md:w-1/2 p-3 md:p-8">
                        <h3 className="text-sm md:text-lg font-bold text-slate-800 flex items-center gap-2 mb-3 md:mb-6"><FileCheck className="text-slate-400 h-4 w-4 md:h-5 md:w-5" /> Verification Details</h3>
                        <div className="space-y-4 md:space-y-6">
                            {renderInputGroup("Chassis Number", "chassisNumber", "text", <Hash className="h-4 w-4 md:h-5 md:w-5" />, "17-digit VIN")}
                            {renderInputGroup("Engine Number", "engineNumber", "text", <Hash className="h-4 w-4 md:h-5 md:w-5" />, "")}

                            <div className="space-y-1.5">
                                <label htmlFor="vehicle-rcBook" className="text-xs md:text-sm font-bold text-slate-700">RC Book Document (Optional)</label>
                                <div className="relative group">
                                    <div className="absolute inset-y-0 left-0 pl-3 md:pl-4 flex items-center pointer-events-none">
                                        <FileText className="h-4 w-4 md:h-5 md:w-5 text-slate-400 group-focus-within:text-teal-500 transition-colors" />
                                    </div>
                                    <input
                                        id="vehicle-rcBook"
                                        name="rcBook"
                                        type="file"
                                        accept=".pdf,image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif,application/pdf"
                                        onChange={handleDocumentChange(setRcBookFile, 'RC Book Document')}
                                        className="block w-full pl-9 pr-3 py-1.5 md:py-2.5 border border-slate-200 rounded-xl text-xs md:text-sm text-slate-900 bg-slate-50 focus:bg-white transition-all font-medium shadow-sm file:mr-4 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-teal-100 file:text-teal-700 hover:file:bg-teal-200 cursor-pointer"
                                    />
                                </div>
                                <p className="text-[11px] text-slate-500">
                                    Max file size: <span className="font-semibold text-slate-700">{MAX_UPLOAD_LABEL}</span> (PDF, JPG, PNG, WEBP, GIF, HEIC). Stored privately for your account only — do <strong>not</strong> upload Aadhaar cards.
                                </p>
                            </div>

                            <div className="space-y-1.5">
                                <label htmlFor="vehicle-insuranceDocument" className="text-xs md:text-sm font-bold text-slate-700">Insurance Document (Optional)</label>
                                <div className="relative group">
                                    <div className="absolute inset-y-0 left-0 pl-3 md:pl-4 flex items-center pointer-events-none">
                                        <FileText className="h-4 w-4 md:h-5 md:w-5 text-slate-400 group-focus-within:text-teal-500 transition-colors" />
                                    </div>
                                    <input
                                        id="vehicle-insuranceDocument"
                                        name="insuranceDocument"
                                        type="file"
                                        accept=".pdf,image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif,application/pdf"
                                        onChange={handleDocumentChange(setInsuranceFile, 'Insurance Document')}
                                        className="block w-full pl-9 pr-3 py-1.5 md:py-2.5 border border-slate-200 rounded-xl text-xs md:text-sm text-slate-900 bg-slate-50 focus:bg-white transition-all font-medium shadow-sm file:mr-4 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-teal-100 file:text-teal-700 hover:file:bg-teal-200 cursor-pointer"
                                    />
                                </div>
                                <p className="text-[11px] text-slate-500">
                                    Max file size: <span className="font-semibold text-slate-700">{MAX_UPLOAD_LABEL}</span> (PDF, JPG, PNG, WEBP, GIF, HEIC). Protected with expiring signed access links and deleted when you remove the vehicle.
                                </p>
                            </div>
                        </div>
                    </div>

                    <div className="w-full md:w-1/2 p-3 md:p-8 bg-slate-50/50">
                        <h3 className="text-sm md:text-lg font-bold text-slate-800 flex items-center gap-2 mb-3 md:mb-6"><Activity className="text-slate-400 h-4 w-4 md:h-5 md:w-5" /> Usage Baseline</h3>
                        <div className="space-y-3 md:space-y-6">
                            {renderInputGroup("Current Odometer (km)", "currentOdometerKm", "number", <Activity className="h-4 w-4 md:h-5 md:w-5" />, "e.g. 15000", null, { min: 0 })}
                            {renderInputGroup("Average Monthly Km", "averageMonthlyKm", "number", <Activity className="h-4 w-4 md:h-5 md:w-5" />, "e.g. 1000", null, { min: 0 })}
                        </div>
                    </div>
                </div>

                <div className="pt-2 flex justify-end">
                    <button
                        type="submit"
                        disabled={isLoading}
                        className="px-5 py-3 md:px-8 md:py-4 border border-transparent text-xs md:text-sm font-bold rounded-xl text-white bg-teal-600 hover:bg-teal-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-teal-500 transition-all shadow-md hover:shadow-xl disabled:opacity-50 flex items-center gap-2"
                    >
                        {isLoading ? 'Registering...' : (
                            <><Car className="h-4 w-4 md:h-5 md:w-5" /> Register Complete Profiling</>
                        )}
                    </button>
                </div>
            </form>
        </div>
    );
};

export default AddVehicle;
